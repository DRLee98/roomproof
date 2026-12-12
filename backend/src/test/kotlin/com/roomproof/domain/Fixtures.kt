// 테스트용 객체 생성 헬퍼. 기준 시각 NOW에서 분 단위로 상대 시각을 만든다.
package com.roomproof.domain

import com.roomproof.domain.rules.EvalContext
import java.time.Instant

val NOW: Instant = Instant.parse("2026-12-12T05:00:00Z") // KST 14:00

fun at(minutesFromNow: Double): Instant = NOW.plusMillis((minutesFromNow * 60_000).toLong())

fun at(minutesFromNow: Int): Instant = at(minutesFromNow.toDouble())

val room = Room("r-101", "b-1", "101", RoomType.STUDIO)

val template = ChecklistTemplate(
    id = "tpl-studio",
    version = 1,
    roomType = RoomType.STUDIO,
    items = listOf(
        ChecklistItem("bed", "item.bed", "ref-bed"),
        ChecklistItem("bath", "item.bath", "ref-bath"),
        ChecklistItem("trash", "item.trash", "ref-trash"),
    ),
)

fun reservation(
    id: String = "res-1",
    checkIn: Instant = at(180),
    checkOut: Instant = at(24 * 60),
    guideDueAt: Instant = at(120),
    guideSentAt: Instant? = null,
    actualCheckOut: Instant? = null,
) = Reservation(id, room.id, checkIn, checkOut, actualCheckOut, guideDueAt, guideSentAt)

fun evidence(itemId: String, minute: Double, via: CaptureVia = CaptureVia.LIVE) =
    Evidence(itemId, "p-$itemId", at(minute), via)

fun evidence(itemId: String, minute: Int, via: CaptureVia = CaptureVia.LIVE) = evidence(itemId, minute.toDouble(), via)

/** 30분 전에 시작해 지금 제출한 정상 작업 (스튜디오 기준 30분) */
fun task(
    status: TaskStatus = TaskStatus.SUBMITTED,
    scan: ScanRecord? = ScanRecord(ScanSource.QR, at(-30), at(0)),
    evidence: List<Evidence> = listOf(evidence("bed", -25), evidence("bath", -15), evidence("trash", -2)),
    checklist: ChecklistSnapshot? = null,
    approvedAt: Instant? = null,
    redoHistory: List<RedoRequest> = emptyList(),
) = CleaningTask("t-1", room.id, "w-1", status, scan, checklist, evidence, redoHistory = redoHistory, approvedAt = approvedAt)

fun ctx(
    task: CleaningTask? = null,
    reservations: List<Reservation> = emptyList(),
    template: ChecklistTemplate? = com.roomproof.domain.template,
) = EvalContext(NOW, room, task, template, reservations, RuleConfig.DEFAULT)

fun TaskChange.applied(): CleaningTask = (this as? TaskChange.Applied)?.task ?: error("거절됨: $this")
