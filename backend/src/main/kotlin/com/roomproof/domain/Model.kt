// 도메인 핵심 타입. store, api 같은 바깥 계층을 모른다.
// 바깥과 주고받는 문자열 코드(예: "in_progress")는 enum의 code에 두고, JSON 변환은 api 계층이 맡는다.
package com.roomproof.domain

import java.time.Instant

interface Coded {
    val code: String
}

/** 문자열 코드로 enum 찾기. 모르는 코드면 null */
inline fun <reified E> codeOf(code: String?): E? where E : Enum<E>, E : Coded =
    enumValues<E>().firstOrNull { it.code == code }

enum class RoomType(override val code: String) : Coded { STUDIO("studio"), TWIN("twin"), SUITE("suite") }

enum class ScanSource(override val code: String) : Coded { QR("qr"), NFC("nfc") }

/** 심각한 순서로 선언한다. 정렬은 ordinal을 쓴다 */
enum class Severity(override val code: String) : Coded { RISK("risk"), WARN("warn"), INFO("info") }

enum class CaptureVia(override val code: String) : Coded { LIVE("live"), FILE("file") }

enum class TaskStatus(override val code: String) : Coded {
    ASSIGNED("assigned"),
    IN_PROGRESS("in_progress"),
    SUBMITTED("submitted"),
    APPROVED("approved"),
    REDO("redo"),
}

enum class RedoReason(override val code: String) : Coded {
    BEDDING_WRINKLE("bedding_wrinkle"),
    BATHROOM_WET("bathroom_wet"),
    HAIR_FOUND("hair_found"),
    ODOR("odor"),
    TRASH_LEFT("trash_left"),
    AMENITY_MISSING("amenity_missing"),
    DUST("dust"),
    PHOTO_RETAKE("photo_retake"), // 사진이 빠졌거나 알아볼 수 없음. 가장 흔한 재요청이라 메모 없이 고르게 한다
    OTHER("other"),
}

enum class RuleId(override val code: String) : Coded {
    ARRIVAL_OVERDUE("arrival-overdue"),
    ARRIVAL_RISK("arrival-risk"),
    GUIDE_NOT_SENT("guide-not-sent"),
    LATE_CHECKOUT("late-checkout"),
    EVIDENCE_GAPS("evidence-gaps"),
    TOO_FAST("too-fast"),
    TOO_SLOW("too-slow"),
}

data class Room(val id: String, val branchId: String, val name: String, val type: RoomType)

data class Worker(val id: String, val branchId: String, val name: String)

data class Reservation(
    val id: String,
    val roomId: String,
    val checkIn: Instant,
    val checkOut: Instant, // 예정 체크아웃
    val actualCheckOut: Instant? = null, // 실제 퇴실 기록
    val guideDueAt: Instant, // 체크인 안내 발송 예정 시각
    val guideSentAt: Instant? = null,
)

data class ChecklistItem(val id: String, val labelKey: String, val referencePhotoId: String)

data class ChecklistTemplate(
    val id: String,
    val version: Int, // 항목을 바꿀 때마다 올린다
    val roomType: RoomType,
    val items: List<ChecklistItem>,
)

/** 작업을 시작할 때 고정한 점검표. 이후 템플릿이 바뀌어도 이 작업은 이 항목으로 판정한다 */
data class ChecklistSnapshot(
    val templateId: String,
    val version: Int,
    val items: List<ChecklistItem>,
    val lockedAt: Instant,
)

data class Evidence(val itemId: String, val photoId: String, val capturedAt: Instant, val capturedVia: CaptureVia)

data class ScanRecord(
    val source: ScanSource,
    val startedAt: Instant,
    val endedAt: Instant? = null, // 제출 시각
)

data class RedoRequest(
    val reason: RedoReason,
    val note: String? = null, // reason == OTHER일 때만
    val requestedAt: Instant,
)

data class CleaningTask(
    val id: String,
    val roomId: String,
    val workerId: String,
    val status: TaskStatus,
    val scan: ScanRecord? = null, // 스캔 전에는 없음. 재청소로 다시 시작하면 새 회차 기록으로 바뀐다
    val checklist: ChecklistSnapshot? = null, // 시작 전, 또는 고정 기능 이전에 시작한 작업은 없음
    val evidence: List<Evidence> = emptyList(), // 지난 회차 사진도 기록으로 남는다
    val redo: RedoRequest? = null, // 마지막 재청소 요청. 다시 제출·승인돼도 기록으로 남긴다
    val approvedAt: Instant? = null,
) {
    /** 이번 회차 사진. 재청소로 다시 시작하면 그 전에 찍은 사진은 판정과 검토에서 빠진다 */
    fun roundEvidence(): List<Evidence> {
        val start = scan?.startedAt ?: return evidence
        return evidence.filter { !it.capturedAt.isBefore(start) }
    }
}

data class Finding(
    val ruleId: RuleId,
    val severity: Severity,
    val roomId: String,
    val taskId: String? = null,
    val reasonKey: String, // 화면 i18n 키
    val params: Map<String, Any>,
)

/** 객실의 현재 작업: 아직 시작 전인 작업이 있으면 그것, 없으면 가장 늦게 시작한 작업 */
fun currentTask(tasks: List<CleaningTask>): CleaningTask? =
    tasks.maxWithOrNull(compareBy<CleaningTask>({ it.scan == null }, { it.scan?.startedAt }, { it.id }))
