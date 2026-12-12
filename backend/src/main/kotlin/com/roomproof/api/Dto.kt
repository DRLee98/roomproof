// 화면과 주고받는 JSON 모양. enum은 문자열 코드로, 사진은 화면에서 바로 쓸 주소로 바꿔 보낸다.
// 프런트엔드 frontend/src/api/types.ts와 짝이다.
package com.roomproof.api

import com.roomproof.app.BoardData
import com.roomproof.app.RoomData
import com.roomproof.app.RoomSnapshot
import com.roomproof.domain.ChecklistItem
import com.roomproof.domain.ChecklistTemplate
import com.roomproof.domain.Finding
import com.roomproof.domain.RedoRequest
import com.roomproof.domain.Reservation
import com.roomproof.domain.RoomType
import com.roomproof.store.StoredTask
import java.time.Instant

data class RoomDto(val id: String, val name: String, val type: String)

data class ScanDto(val source: String, val startedAt: Instant, val endedAt: Instant?)

data class ChecklistItemDto(val id: String, val labelKey: String, val referencePhotoId: String, val referencePhotoUrl: String?)

data class ChecklistDto(val templateId: String, val version: Int, val lockedAt: Instant, val items: List<ChecklistItemDto>)

/** current: 이번 회차 사진인지. 재청소로 다시 시작하면 지난 회차 사진은 false */
data class EvidenceDto(val itemId: String, val photoId: String, val photoUrl: String?, val capturedAt: Instant, val capturedVia: String, val current: Boolean)

/** itemIds: 다시 할 점검 항목. 비어 있으면 전체 */
data class RedoDto(val reason: String, val note: String?, val requestedAt: Instant, val itemIds: List<String>)

data class TaskDto(
    val id: String,
    val workerId: String,
    val status: String,
    val scan: ScanDto?,
    val checklist: ChecklistDto?,
    val evidence: List<EvidenceDto>,
    val redo: RedoDto?, // 마지막 요청
    val redoHistory: List<RedoDto>, // 요청 이력, 요청 순
    val approvedAt: Instant?,
    val version: Long,
)

data class ReservationDto(
    val id: String,
    val checkIn: Instant,
    val checkOut: Instant,
    val actualCheckOut: Instant?,
    val guideDueAt: Instant,
    val guideSentAt: Instant?,
)

data class FindingDto(val ruleId: String, val severity: String, val taskId: String?, val reasonKey: String, val params: Map<String, Any>)

/**
 * arrivalId: 기준 예약 id. 이 청소가 맞춰야 할 입실이다. 입실 시각이 지났어도 승인 전이면 그 예약을 가리킨다.
 * 화면은 판정이나 화면 시계로 다시 고르지 않고 이 값만 쓴다. 입실이 없으면 빠진다
 */
data class RoomStateDto(val room: RoomDto, val task: TaskDto?, val reservations: List<ReservationDto>, val findings: List<FindingDto>, val arrivalId: String?)

data class WorkerDto(val id: String, val name: String)

data class TemplateDto(val id: String, val version: Int, val roomType: String, val items: List<ChecklistItemDto>)

/** 처음 접속하거나 다시 연결했을 때 받는 전체 상태. seq보다 큰 이벤트만 이어서 적용한다 */
data class BoardDto(
    val branchId: String,
    val seq: Long,
    val serverTime: Instant,
    val seededAt: Instant?,
    val baselineMinutes: Map<String, Int>,
    val durationRatios: Map<String, Double>, // 소요 시간 막대의 빠름·느림 구간
    val rooms: List<RoomStateDto>,
    val workers: List<WorkerDto>,
    val templates: List<TemplateDto>,
)

/**
 * 웹소켓 이벤트이자 쓰기 API의 응답.
 * - type=room: 객실 하나의 새 상태. 객실마다 seq가 더 큰 것만 적용한다.
 * - type=reset: 데모 초기화. 전체 상태를 다시 받는다.
 */
data class BoardEventDto(val type: String, val seq: Long, val room: RoomStateDto? = null)

private class PhotoUrls(private val urls: Map<String, String>) {
    operator fun get(id: String): String? = urls[id]
}

private fun ChecklistItem.toDto(urls: PhotoUrls) = ChecklistItemDto(id, labelKey, referencePhotoId, urls[referencePhotoId])

private fun ChecklistTemplate.toDto(urls: PhotoUrls) = TemplateDto(id, version, roomType.code, items.map { it.toDto(urls) })

private fun Reservation.toDto() = ReservationDto(id, checkIn, checkOut, actualCheckOut, guideDueAt, guideSentAt)

fun Finding.toDto() = FindingDto(ruleId.code, severity.code, taskId, reasonKey, params)

private fun RedoRequest.toDto() = RedoDto(reason.code, note, requestedAt, itemIds)

private fun StoredTask.toDto(urls: PhotoUrls): TaskDto {
    val round = task.roundEvidence().toSet()
    return TaskDto(
        id = task.id,
        workerId = task.workerId,
        status = task.status.code,
        scan = task.scan?.let { ScanDto(it.source.code, it.startedAt, it.endedAt) },
        checklist = task.checklist?.let { c -> ChecklistDto(c.templateId, c.version, c.lockedAt, c.items.map { it.toDto(urls) }) },
        evidence = task.evidence.map { EvidenceDto(it.itemId, it.photoId, urls[it.photoId], it.capturedAt, it.capturedVia.code, it in round) },
        redo = task.redo?.toDto(),
        redoHistory = task.redoHistory.map { it.toDto() },
        approvedAt = task.approvedAt,
        version = version,
    )
}

private fun RoomSnapshot.toDto(urls: PhotoUrls) = RoomStateDto(
    room = RoomDto(room.id, room.name, room.type.code),
    task = task?.toDto(urls),
    reservations = reservations.map { it.toDto() },
    findings = findings.map { it.toDto() },
    arrivalId = arrival?.id,
)

fun RoomData.toDto(): RoomStateDto = snapshot.toDto(PhotoUrls(photoUrls))

fun BoardData.toDto(seq: Long): BoardDto {
    val urls = PhotoUrls(photoUrls)
    return BoardDto(
        branchId = branchId,
        seq = seq,
        serverTime = now,
        seededAt = seededAt,
        baselineMinutes = RoomType.entries.associate { it.code to config.baselineOf(it) },
        durationRatios = mapOf("tooFast" to config.tooFastRatio, "tooSlow" to config.tooSlowRatio),
        rooms = rooms.map { it.toDto(urls) },
        workers = workers.map { WorkerDto(it.id, it.name) },
        templates = templates.map { it.toDto(urls) },
    )
}

fun BoardData.roomDtos(): List<RoomStateDto> {
    val urls = PhotoUrls(photoUrls)
    return rooms.map { it.toDto(urls) }
}
