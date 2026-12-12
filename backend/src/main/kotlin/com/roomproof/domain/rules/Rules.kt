// 규칙 평가 입력, 규칙 묶음 실행, 규칙들이 공유하는 예약 조회 헬퍼.
// 새 규칙은 파일을 추가하고 ALL에 넣으면 된다.
package com.roomproof.domain.rules

import com.roomproof.domain.ChecklistTemplate
import com.roomproof.domain.CleaningTask
import com.roomproof.domain.Finding
import com.roomproof.domain.Reservation
import com.roomproof.domain.Room
import com.roomproof.domain.RuleConfig
import com.roomproof.domain.TaskStatus
import com.roomproof.domain.checkInDeadline
import java.time.Duration
import java.time.Instant

data class EvalContext(
    val now: Instant,
    val room: Room,
    val task: CleaningTask?, // 이 객실의 현재 청소 작업 (없으면 미배정)
    val template: ChecklistTemplate?,
    val reservations: List<Reservation>, // 이 객실의 예약
    val config: RuleConfig,
)

fun interface Rule {
    fun evaluate(ctx: EvalContext): List<Finding>
}

private val ALL: List<Rule> = listOf(ArrivalOverdue, ArrivalRisk, GuideNotSent, LateCheckout, EvidenceGaps, DurationOutlier)

/** 한 객실(과 그 작업)에 모든 규칙을 적용해 심각도순으로 반환. 같은 심각도는 규칙 순서를 지킨다 */
fun evaluateRoom(ctx: EvalContext): List<Finding> = ALL.flatMap { it.evaluate(ctx) }.sortedBy { it.severity.ordinal }

/** now 이후 가장 먼저 입실하는 예약 */
internal fun nextArrival(reservations: List<Reservation>, now: Instant): Reservation? =
    reservations.filter { it.checkIn.isAfter(now) }.minByOrNull { it.checkIn }

/**
 * 입실 시각이 지났고(window 안) 아직 투숙 기간인 예약 중 가장 최근 것. 입실 지연 판정용.
 * nextArrival은 입실 시각이 지나면 그 예약을 놓치므로, 이미 문 앞에 있을 손님은 이것으로 찾는다.
 */
internal fun dueArrival(reservations: List<Reservation>, now: Instant, window: Duration): Reservation? =
    reservations
        .filter { !it.checkIn.isAfter(now) && it.checkIn.plus(window).isAfter(now) && it.checkOut.isAfter(now) }
        .maxByOrNull { it.checkIn }

/**
 * 이 객실이 맞춰야 할 입실(기준 예약). 두 화면은 "몇 시 입실"을 이 값 하나로 보여 준다.
 * 입실 시각이 지났어도(입실 지연 기간 안) 입실 준비가 끝나기 전이면 그 손님이 기준이다. 문 앞이나 객실 안에 있을 수 있다.
 * 입실 준비가 끝났다 = 청소가 승인됐고 출입 안내도 보냈다. 끝났거나 지난 입실이 없으면 다음 입실.
 * 입실 지연 기간이 지났어도 출입 안내를 아직 안 보냈으면 체크인 마감까지는 그 예약이 기준이다(안내 미발송이 그 예약을 말한다).
 * 입실 지연 규칙도 이 값을 써서, 그 판정이 있으면 기준 예약과 늘 같은 예약을 가리킨다.
 */
fun arrivalFor(ctx: EvalContext): Reservation? {
    val due = dueArrival(ctx.reservations, ctx.now, Duration.ofMinutes(ctx.config.arrivalOverdueWindowMinutes))
    val ready = ctx.task?.status == TaskStatus.APPROVED && due?.guideSentAt != null
    return due?.takeUnless { ready } ?: guidePendingArrival(ctx) ?: nextArrival(ctx.reservations, ctx.now)
}

/** 입실 시각이 지났고 출입 안내를 아직 안 보낸 예약 중 가장 최근 것. 체크인 마감 전이고 투숙 중일 때만 */
private fun guidePendingArrival(ctx: EvalContext): Reservation? =
    ctx.reservations
        .filter {
            !it.checkIn.isAfter(ctx.now) && it.guideSentAt == null && it.checkOut.isAfter(ctx.now) &&
                checkInDeadline(it, ctx.config).isAfter(ctx.now)
        }
        .maxByOrNull { it.checkIn }

/** 주어진 예약 바로 앞에 입실한 예약 (직전 투숙). 그보다 오래된 예약은 보지 않는다 */
internal fun previousStay(reservations: List<Reservation>, next: Reservation): Reservation? =
    reservations.filter { it.id != next.id && next.checkIn.isAfter(it.checkIn) }.maxByOrNull { it.checkIn }

/** 청소가 끝나 입실을 막지 않는 상태인지 (제출 또는 승인). 입실 위험 판정용 */
internal fun isSubmitted(task: CleaningTask?): Boolean =
    task?.status == TaskStatus.SUBMITTED || task?.status == TaskStatus.APPROVED

/**
 * 매니저 결정을 기다리는 작업인지 (제출됨). 증빙·소요 시간 규칙은 검토용 신호라 이때만 낸다.
 * 승인하거나 재청소를 보내면 매니저가 이미 본 것이므로 신호를 거둔다(다시 제출하면 다시 판정).
 */
internal fun awaitingReview(task: CleaningTask?): Boolean = task?.status == TaskStatus.SUBMITTED
