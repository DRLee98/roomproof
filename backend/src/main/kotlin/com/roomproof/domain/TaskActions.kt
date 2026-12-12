// 작업 상태를 바꾸는 행동. 청소자(시작, 사진, 제출)와 매니저(승인, 재청소 요청).
// 모두 새 작업을 돌려주고, 할 수 없는 행동은 이유 코드와 함께 거절한다. 저장과 알림은 바깥 계층이 한다.
package com.roomproof.domain

import java.time.Instant

sealed interface TaskChange {
    data class Applied(val task: CleaningTask) : TaskChange

    data class Refused(val refusal: Refusal) : TaskChange
}

enum class Refusal(override val code: String) : Coded {
    NOT_SUBMITTED("not-submitted"), // 승인·재청소는 제출된 작업만
    NOTE_REQUIRED("note-required"), // '기타' 사유는 메모가 있어야 한다
    NOT_IN_PROGRESS("not-in-progress"), // 사진·제출은 진행 중인 작업만
    UNKNOWN_ITEM("unknown-item"), // 고정된 점검표에 없는 항목
    ALREADY_SUBMITTED("already-submitted"), // 제출·승인된 작업은 다시 시작하지 않는다
    ITEMS_REQUIRED("items-required"), // 재청소는 다시 할 항목을 하나 이상 골라야 한다
}

private fun applied(task: CleaningTask) = TaskChange.Applied(task)

private fun refused(refusal: Refusal) = TaskChange.Refused(refusal)

/** 템플릿을 복사해 고정본을 만든다. 템플릿을 나중에 고쳐도 고정본은 바뀌지 않는다 */
fun lockChecklist(template: ChecklistTemplate, now: Instant) =
    ChecklistSnapshot(template.id, template.version, template.items.toList(), now)

/** 판정에 쓸 항목. 고정본이 있으면 그것, 없으면(고정 이전 작업) 현재 템플릿, 둘 다 없으면 null */
fun checklistItems(task: CleaningTask, fallback: ChecklistTemplate?): List<ChecklistItem>? =
    task.checklist?.items ?: fallback?.items

/**
 * 문 앞 QR(또는 NFC)을 찍어 작업을 시작한다.
 * - 처음 찍으면 시작 시각과 점검표를 고정한다. 진행 중에 다시 찍으면 고정된 값을 그대로 둔다.
 * - 재청소 요청을 받은 작업을 다시 찍으면 새 회차를 연다: 시작 시각을 새로 잡고, 점검표 고정본은 유지한다.
 */
fun startTask(task: CleaningTask, source: ScanSource, template: ChecklistTemplate, now: Instant): TaskChange =
    when (task.status) {
        TaskStatus.SUBMITTED, TaskStatus.APPROVED -> refused(Refusal.ALREADY_SUBMITTED)
        TaskStatus.REDO -> applied(
            task.copy(
                status = TaskStatus.IN_PROGRESS,
                scan = ScanRecord(source, now),
                checklist = task.checklist ?: lockChecklist(template, now),
            ),
        )
        TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS ->
            if (task.scan != null && task.checklist != null) {
                applied(task)
            } else {
                applied(
                    task.copy(
                        status = TaskStatus.IN_PROGRESS,
                        scan = task.scan ?: ScanRecord(source, now),
                        checklist = task.checklist ?: lockChecklist(template, now),
                    ),
                )
            }
    }

/** 항목 사진을 붙인다. 같은 항목을 다시 찍으면 마지막 사진을 쓴다(지난 사진도 기록으로 남는다) */
fun addEvidence(task: CleaningTask, itemId: String, photoId: String, via: CaptureVia, now: Instant): TaskChange {
    if (task.status != TaskStatus.IN_PROGRESS) return refused(Refusal.NOT_IN_PROGRESS)
    val items = task.checklist?.items ?: return refused(Refusal.NOT_IN_PROGRESS)
    if (items.none { it.id == itemId }) return refused(Refusal.UNKNOWN_ITEM)
    return applied(task.copy(evidence = task.evidence + Evidence(itemId, photoId, now, via)))
}

/**
 * 청소를 마치고 제출한다. 빠진 사진이 있어도 제출은 받는다.
 * 현장에서 찍을 수 없는 경우가 있고, 누락은 매니저 화면의 검토 신호(evidence-gaps)로 드러난다.
 */
fun submitTask(task: CleaningTask, now: Instant): TaskChange {
    if (task.status != TaskStatus.IN_PROGRESS) return refused(Refusal.NOT_IN_PROGRESS)
    val scan = task.scan ?: return refused(Refusal.NOT_IN_PROGRESS)
    return applied(task.copy(status = TaskStatus.SUBMITTED, scan = scan.copy(endedAt = now)))
}

/** 승인은 제출된 작업만 */
fun approveTask(task: CleaningTask, now: Instant): TaskChange {
    if (task.status != TaskStatus.SUBMITTED) return refused(Refusal.NOT_SUBMITTED)
    return applied(task.copy(status = TaskStatus.APPROVED, approvedAt = now))
}

/**
 * 재청소 요청. 제출된 작업과, 승인 뒤 문제를 발견한 작업에 보낼 수 있다.
 * 문제가 있는 항목만 골라 다시 하게 한다. 고르지 않은 항목은 지난 사진을 그대로 쓴다.
 * 요청은 이력에 쌓인다: 몇 번 반려됐고 어느 항목이었는지가 남는다.
 * '기타'가 아닌 사유의 메모는 버린다: 번역할 수 없는 자유 입력을 줄이려고 사유는 코드로 고르게 했다.
 */
fun requestRedo(task: CleaningTask, reason: RedoReason, note: String?, itemIds: List<String>, now: Instant): TaskChange {
    if (task.status != TaskStatus.SUBMITTED && task.status != TaskStatus.APPROVED) return refused(Refusal.NOT_SUBMITTED)
    val trimmed = note?.trim()
    if (reason == RedoReason.OTHER && trimmed.isNullOrEmpty()) return refused(Refusal.NOTE_REQUIRED)
    val picked = itemIds.distinct()
    if (picked.isEmpty()) return refused(Refusal.ITEMS_REQUIRED)
    val known = task.checklist?.items?.map { it.id }
    if (known != null && picked.any { it !in known }) return refused(Refusal.UNKNOWN_ITEM)
    val request = RedoRequest(reason, if (reason == RedoReason.OTHER) trimmed else null, now, picked)
    return applied(
        task.copy(
            status = TaskStatus.REDO,
            approvedAt = null, // 승인 뒤 재청소면 승인 시각을 지운다
            redoHistory = task.redoHistory + request,
        ),
    )
}
