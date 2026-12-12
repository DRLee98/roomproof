// 시각 규칙: 입실 지연, 입실 위험, 안내 미발송, 체크아웃 지연. 작업 상태와 상관없이 시간이 흐르면 생기고 사라진다.
// 그래서 서버가 1분마다 다시 판정해 바뀐 객실만 알린다.
package com.roomproof.domain.rules

import com.roomproof.domain.Finding
import com.roomproof.domain.RuleId
import com.roomproof.domain.Severity
import com.roomproof.domain.TaskStatus
import com.roomproof.domain.checkInDeadline
import com.roomproof.domain.minutesBetween
import java.time.Duration
import kotlin.math.floor

private fun floorMinutes(value: Double): Int = floor(value).toInt()

/**
 * 입실 시각이 지났는데 청소가 승인되지 않은 객실. 손님이 이미 문 앞이나 객실 안에 있을 수 있는 가장 급한 경우다.
 * 입실 위험(ArrivalRisk)은 다음 입실만 보므로 입실 시각이 지나는 순간 신호가 사라졌다. 그 빈자리를 이 규칙이 잇는다.
 * 대상: 기준 예약(arrivalFor)의 입실 시각이 지났을 때. 기준 예약은 입실 지연 기간(arrivalOverdueWindowMinutes) 안에
 * 지났고 아직 투숙 기간인 예약 중 가장 최근 것이다. 그 뒤에는 거둔다. 그때까지 풀리지 않았다면 손님 문의로 이미
 * 드러났을 것이고, 목록에 계속 남으면 잡음이 된다.
 * 단계: 제출 전이면 "아직 청소 제출 없음"(청소를 서두를 일), 제출 뒤 검토 전이면 "사진 검토 전"(바로 볼 일).
 * 제출로 신호를 거두면 손님이 기다리는 방이 바로 승인해야 할 순간에 목록 위에서 사라져, 승인할 때까지 남긴다.
 * 가정: 작업과 예약을 잇는 값이 없어 객실의 현재 작업을 그 입실을 위한 청소로 본다.
 * 투숙 중에 다음 청소 작업을 미리 만들어 두는 운영이라면 오탐이 생기므로, 작업에 예약 id를 붙여야 한다.
 */
object ArrivalOverdue : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        if (ctx.task?.status == TaskStatus.APPROVED) return emptyList() // 안내만 남았으면 안내 미발송의 몫
        // 기준 예약이 지난 입실이어도 입실 지연은 입실 후 정해진 시간(기본 6시간)까지만. 그 뒤로 남는 건 안내 미발송 때문이다
        val window = Duration.ofMinutes(ctx.config.arrivalOverdueWindowMinutes)
        val due = arrivalFor(ctx)?.takeIf { !it.checkIn.isAfter(ctx.now) && it.checkIn.plus(window).isAfter(ctx.now) } ?: return emptyList()
        val submitted = ctx.task?.status == TaskStatus.SUBMITTED
        return listOf(
            Finding(
                ruleId = RuleId.ARRIVAL_OVERDUE,
                severity = Severity.RISK,
                roomId = ctx.room.id,
                taskId = ctx.task?.id,
                reasonKey = if (submitted) "finding.arrivalOverdueReview" else "finding.arrivalOverdue",
                params = mapOf(
                    "reservationId" to due.id,
                    "minutes" to floorMinutes(minutesBetween(due.checkIn, ctx.now)),
                ),
            ),
        )
    }
}

/** 다음 입실이 임박했는데 청소가 제출되지 않은 객실 */
object ArrivalRisk : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        val next = nextArrival(ctx.reservations, ctx.now) ?: return emptyList()
        if (isSubmitted(ctx.task)) return emptyList()
        val minutesLeft = floorMinutes(minutesBetween(ctx.now, next.checkIn))
        if (minutesLeft > ctx.config.arrivalRiskMinutes) return emptyList()
        return listOf(
            Finding(
                ruleId = RuleId.ARRIVAL_RISK,
                severity = Severity.RISK,
                roomId = ctx.room.id,
                taskId = ctx.task?.id,
                reasonKey = "finding.arrivalRisk",
                params = mapOf("reservationId" to next.id, "minutes" to minutesLeft),
            ),
        )
    }
}

/**
 * 체크인 안내 발송 예정 시각이 지났는데 발송 기록이 없는 예약.
 * 경보 기간: 발송 예정 시각 ~ 체크인 마감(checkInDeadline). 손님이 들어올 수 있는 동안은 안내가 없으면 입실이 막히므로
 * 마감까지 유지하고, 마감 뒤에는 투숙객이 이미 들어왔거나 문의했을 테니 목록의 잡음이 되지 않게 거둔다.
 * reminder: 발송 예정 시각부터 지난 시간 수(0, 1, 2…). 이 값이 바뀌는 매시간 매니저 화면이 그 줄을 다시 강조한다.
 */
object GuideNotSent : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        return ctx.reservations
            .filter { it.guideSentAt == null && !it.guideDueAt.isAfter(ctx.now) && checkInDeadline(it, ctx.config).isAfter(ctx.now) }
            .map {
                val overdue = floorMinutes(minutesBetween(it.guideDueAt, ctx.now))
                Finding(
                    ruleId = RuleId.GUIDE_NOT_SENT,
                    severity = Severity.RISK,
                    roomId = ctx.room.id,
                    reasonKey = "finding.guideNotSent",
                    params = mapOf(
                        "reservationId" to it.id,
                        "overdueMinutes" to overdue,
                        "reminder" to overdue / 60,
                    ),
                )
            }
    }
}

/**
 * 다음 입실 직전 투숙의 예정 체크아웃이 지났는데 퇴실 기록이 없고, 다음 입실이 가까운 객실.
 * 직전 투숙만 본다. 그보다 오래된 예약의 퇴실 기록 누락은 다음 입실을 막지 않으므로 신호로 쓰지 않는다.
 */
object LateCheckout : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        val next = nextArrival(ctx.reservations, ctx.now) ?: return emptyList()
        val previous = previousStay(ctx.reservations, next) ?: return emptyList()
        if (previous.actualCheckOut != null || previous.checkOut.isAfter(ctx.now)) return emptyList()
        val minutesUntilNext = floorMinutes(minutesBetween(ctx.now, next.checkIn))
        if (minutesUntilNext > ctx.config.lateCheckoutWindowMinutes) return emptyList()
        return listOf(
            Finding(
                ruleId = RuleId.LATE_CHECKOUT,
                severity = Severity.WARN,
                roomId = ctx.room.id,
                reasonKey = "finding.lateCheckout",
                params = mapOf(
                    "overdueMinutes" to floorMinutes(minutesBetween(previous.checkOut, ctx.now)),
                    "minutesUntilNext" to minutesUntilNext,
                ),
            ),
        )
    }
}
