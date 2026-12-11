// 시각 규칙: 입실 위험, 안내 미발송, 체크아웃 지연. 작업 상태와 상관없이 시간이 흐르면 생기고 사라진다.
// 그래서 서버가 1분마다 다시 판정해 바뀐 객실만 알린다.
package com.roomproof.domain.rules

import com.roomproof.domain.Finding
import com.roomproof.domain.RuleId
import com.roomproof.domain.Severity
import com.roomproof.domain.minutesBetween
import java.time.Duration
import kotlin.math.floor

private fun floorMinutes(value: Double): Int = floor(value).toInt()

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
                params = mapOf("minutes" to minutesLeft),
            ),
        )
    }
}

/**
 * 체크인 안내 발송 예정 시각이 지났는데 발송 기록이 없는 예약.
 * 경보 기간: 발송 예정 시각 ~ 체크인 + guideAlertGraceMinutes.
 * 체크인 직후는 안내가 없으면 입실이 막히는 가장 위험한 구간이라 유지하고,
 * 그 뒤에는 투숙객이 다른 경로로 입실했거나 이미 문의했을 가능성이 커 매니저 큐의 잡음이 된다.
 */
object GuideNotSent : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        val grace = Duration.ofMinutes(ctx.config.guideAlertGraceMinutes)
        return ctx.reservations
            .filter { it.guideSentAt == null && !it.guideDueAt.isAfter(ctx.now) && it.checkIn.plus(grace).isAfter(ctx.now) }
            .map {
                Finding(
                    ruleId = RuleId.GUIDE_NOT_SENT,
                    severity = Severity.RISK,
                    roomId = ctx.room.id,
                    reasonKey = "finding.guideNotSent",
                    params = mapOf(
                        "reservationId" to it.id,
                        "overdueMinutes" to floorMinutes(minutesBetween(it.guideDueAt, ctx.now)),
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
