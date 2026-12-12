// 규칙 임계값과 객실 유형별 기준 소요 시간. 모두 가정값이며 운영 데이터로 보정해야 한다.
package com.roomproof.domain

import java.time.Instant
import java.time.ZoneOffset

data class RuleConfig(
    val baselineMinutes: Map<RoomType, Int>, // 객실 유형별 기준 청소 시간
    val arrivalRiskMinutes: Int, // 다음 입실까지 이 시간 이하이고 미제출이면 위험
    val arrivalOverdueWindowMinutes: Long, // 입실 시각이 지난 뒤 이 시간까지 미제출이면 입실 지연
    val lateCheckoutWindowMinutes: Int, // 미퇴실 상태에서 다음 입실까지 이 시간 이하면 주의
    val checkInCutoffHour: Int, // 체크인 마감: 체크인 날 이 시각(서비스 지역 시각, 24 = 그날 밤 12시)까지 안내 미발송 경보를 유지
    val serviceZone: ZoneOffset, // 마감처럼 "그날 몇 시"로 정한 값을 계산할 지역 시각 (한국: UTC+9, 서머타임 없음)
    val tooFastRatio: Double, // 기준 대비 이 비율 미만이면 너무 빠름
    val tooSlowRatio: Double, // 기준 대비 이 비율 초과면 너무 느림
) {
    fun baselineOf(type: RoomType): Int = baselineMinutes.getValue(type)

    companion object {
        val DEFAULT = RuleConfig(
            baselineMinutes = mapOf(RoomType.STUDIO to 30, RoomType.TWIN to 40, RoomType.SUITE to 60),
            arrivalRiskMinutes = 60,
            arrivalOverdueWindowMinutes = 360,
            lateCheckoutWindowMinutes = 90,
            checkInCutoffHour = 24,
            serviceZone = ZoneOffset.ofHours(9),
            tooFastRatio = 0.5,
            tooSlowRatio = 2.0,
        )
    }
}

private const val MS_PER_MINUTE = 60_000.0

/**
 * 예약의 체크인 마감 시각: 체크인 날(서비스 지역 시각) checkInCutoffHour시.
 * 마감보다 늦게 체크인하는 예약이면 체크인 시각을 마감으로 본다.
 */
fun checkInDeadline(reservation: Reservation, config: RuleConfig): Instant {
    val day = reservation.checkIn.atOffset(config.serviceZone).toLocalDate()
    val cutoff = day.atStartOfDay().plusHours(config.checkInCutoffHour.toLong()).toInstant(config.serviceZone)
    return maxOf(cutoff, reservation.checkIn)
}

/** a에서 b까지 몇 분인지 (b가 늦으면 양수, 소수 포함) */
fun minutesBetween(a: Instant, b: Instant): Double = (b.toEpochMilli() - a.toEpochMilli()) / MS_PER_MINUTE

/** 스캔 시작부터 제출까지 걸린 분. 아직 제출 전이면 null */
fun taskDurationMinutes(task: CleaningTask): Double? {
    val scan = task.scan ?: return null
    val ended = scan.endedAt ?: return null
    return minutesBetween(scan.startedAt, ended)
}

/** 기준 소요 시간 대비 비율 (1 = 기준과 같음). 계산할 수 없으면 null */
fun durationRatio(task: CleaningTask, roomType: RoomType, config: RuleConfig): Double? =
    taskDurationMinutes(task)?.let { it / config.baselineOf(roomType) }
