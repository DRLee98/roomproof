// 작업 행동 테스트: 점검표 고정, 시작·사진·제출(청소자), 승인·재청소(매니저).
package com.roomproof.domain

import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

class TaskActionsTest {
    private val templateV2 = template.copy(version = 2, items = template.items + ChecklistItem("fridge", "item.fridge", "ref-fridge"))
    private val later = NOW.plusSeconds(20 * 60)

    private fun assigned() = task(TaskStatus.ASSIGNED, scan = null, evidence = emptyList())

    private val BED = listOf("bed")

    private fun started() = startTask(assigned(), ScanSource.QR, template, NOW).applied()

    @Nested
    inner class `점검표 고정` {
        @Test
        fun `템플릿 id, 버전, 항목, 고정 시각을 담는다`() {
            val snap = lockChecklist(template, NOW)
            assertEquals("tpl-studio", snap.templateId)
            assertEquals(1, snap.version)
            assertEquals(listOf("bed", "bath", "trash"), snap.items.map { it.id })
            assertEquals(NOW, snap.lockedAt)
        }

        @Test
        fun `고정한 뒤 원본 항목 목록을 고쳐도 고정본은 그대로`() {
            val items = template.items.toMutableList()
            val snap = lockChecklist(template.copy(items = items), NOW)
            items += ChecklistItem("fridge", "item.fridge", "ref-fridge")
            assertEquals(3, snap.items.size)
        }

        @Test
        fun `판정 항목은 고정본이 우선, 없으면 현재 템플릿, 둘 다 없으면 null`() {
            assertEquals(listOf("bed", "bath", "trash"), checklistItems(task(checklist = lockChecklist(template, NOW)), templateV2)?.map { it.id })
            assertEquals(4, checklistItems(task(), templateV2)?.size)
            assertNull(checklistItems(task(), null))
        }
    }

    @Nested
    inner class `작업 시작` {
        @Test
        fun `처음 찍으면 진행 중으로 바꾸고 시작 시각과 점검표를 고정`() {
            val t = started()
            assertEquals(TaskStatus.IN_PROGRESS, t.status)
            assertEquals(ScanRecord(ScanSource.QR, NOW), t.scan)
            assertEquals(1, t.checklist?.version)
        }

        @Test
        fun `진행 중에 다시 찍으면 처음 시작 시각과 고정본을 유지 (그사이 템플릿이 v2가 돼도)`() {
            val first = started()
            val again = startTask(first, ScanSource.NFC, templateV2, later).applied()
            assertSame(first, again)
        }

        @Test
        fun `고정 기능 이전에 시작한 작업은 시작 시각은 두고 점검표만 고정`() {
            val legacy = task(TaskStatus.IN_PROGRESS, scan = ScanRecord(ScanSource.QR, at(-30)))
            val t = startTask(legacy, ScanSource.NFC, templateV2, NOW).applied()
            assertEquals(ScanRecord(ScanSource.QR, at(-30)), t.scan)
            assertEquals(2, t.checklist?.version)
        }

        @Test
        fun `제출·승인된 작업은 다시 시작하지 않는다`() {
            for (status in listOf(TaskStatus.SUBMITTED, TaskStatus.APPROVED)) {
                assertEquals(TaskChange.Refused(Refusal.ALREADY_SUBMITTED), startTask(task(status), ScanSource.QR, template, NOW), status.code)
            }
        }

        @Test
        fun `재청소 작업을 다시 찍으면 새 회차 - 시작 시각을 새로 잡고 고정본과 지난 사진 기록은 유지`() {
            val redo = task(TaskStatus.REDO, checklist = lockChecklist(template, at(-30)))
            val t = startTask(redo, ScanSource.QR, templateV2, NOW).applied()
            assertEquals(TaskStatus.IN_PROGRESS, t.status)
            assertEquals(ScanRecord(ScanSource.QR, NOW), t.scan)
            assertEquals(1, t.checklist?.version)
            assertEquals(3, t.evidence.size)
            assertEquals(0, t.roundEvidence().size)
        }
    }

    @Nested
    inner class `사진과 제출` {
        @Test
        fun `진행 중 작업에 고정된 항목 사진을 붙인다`() {
            val t = addEvidence(started(), "bath", "p-1", CaptureVia.LIVE, later).applied()
            assertEquals(listOf(Evidence("bath", "p-1", later, CaptureVia.LIVE)), t.evidence)
        }

        @Test
        fun `점검표에 없는 항목은 거절`() {
            assertEquals(TaskChange.Refused(Refusal.UNKNOWN_ITEM), addEvidence(started(), "fridge", "p-1", CaptureVia.LIVE, later))
        }

        @Test
        fun `시작 전이거나 제출한 작업에는 사진을 붙이지 않는다`() {
            for (t in listOf(assigned(), task())) {
                assertEquals(TaskChange.Refused(Refusal.NOT_IN_PROGRESS), addEvidence(t, "bed", "p-1", CaptureVia.LIVE, later), t.status.code)
            }
        }

        @Test
        fun `제출하면 종료 시각을 남기고 검토 대기로 (사진이 빠져도 받는다)`() {
            val t = submitTask(started(), later).applied()
            assertEquals(TaskStatus.SUBMITTED, t.status)
            assertEquals(later, t.scan?.endedAt)
        }

        @Test
        fun `시작 전 작업은 제출할 수 없다`() {
            assertEquals(TaskChange.Refused(Refusal.NOT_IN_PROGRESS), submitTask(assigned(), later))
        }
    }

    @Nested
    inner class `매니저 결정` {
        @Test
        fun `제출된 작업을 승인하고 승인 시각을 남긴다`() {
            val t = approveTask(task(), NOW).applied()
            assertEquals(TaskStatus.APPROVED, t.status)
            assertEquals(NOW, t.approvedAt)
        }

        @Test
        fun `제출 전이거나 이미 결정된 작업은 승인을 거절`() {
            for (status in listOf(TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS, TaskStatus.APPROVED, TaskStatus.REDO)) {
                assertEquals(TaskChange.Refused(Refusal.NOT_SUBMITTED), approveTask(task(status), NOW), status.code)
            }
        }

        @Test
        fun `재청소는 사유 코드와 요청 시각을 남기고 상태를 redo로`() {
            val t = requestRedo(task(), RedoReason.HAIR_FOUND, null, BED, NOW).applied()
            assertEquals(TaskStatus.REDO, t.status)
            assertEquals(RedoRequest(RedoReason.HAIR_FOUND, null, NOW, listOf("bed")), t.redo)
        }

        @Test
        fun `다시 할 항목을 하나도 고르지 않으면 거절, 점검표에 없는 항목도 거절`() {
            val locked = task(checklist = lockChecklist(template, NOW))
            assertEquals(TaskChange.Refused(Refusal.ITEMS_REQUIRED), requestRedo(locked, RedoReason.DUST, null, emptyList(), NOW))
            assertEquals(TaskChange.Refused(Refusal.UNKNOWN_ITEM), requestRedo(locked, RedoReason.DUST, null, listOf("fridge"), NOW))
            assertEquals(listOf("bath"), requestRedo(locked, RedoReason.DUST, null, listOf("bath", "bath"), NOW).applied().redo?.itemIds)
        }

        @Test
        fun `다시 요청하면 이력에 쌓이고 지난 요청은 지우지 않는다`() {
            val first = requestRedo(task(), RedoReason.DUST, null, listOf("bath"), NOW).applied()
            val second = requestRedo(first.copy(status = TaskStatus.SUBMITTED), RedoReason.ODOR, null, listOf("bed"), later).applied()
            assertEquals(listOf(RedoReason.DUST, RedoReason.ODOR), second.redoHistory.map { it.reason })
            assertEquals(RedoReason.ODOR, second.redo?.reason)
        }

        @Test
        fun `'기타'가 아닌 사유에 적은 메모는 버린다`() {
            assertNull(requestRedo(task(), RedoReason.DUST, "창틀", BED, NOW).applied().redo?.note)
        }

        @Test
        fun `'기타'는 메모가 있어야 하고, 앞뒤 공백은 지운다`() {
            assertEquals(TaskChange.Refused(Refusal.NOTE_REQUIRED), requestRedo(task(), RedoReason.OTHER, null, BED, NOW))
            assertEquals(TaskChange.Refused(Refusal.NOTE_REQUIRED), requestRedo(task(), RedoReason.OTHER, "   ", BED, NOW))
            assertEquals("커튼 얼룩", requestRedo(task(), RedoReason.OTHER, "  커튼 얼룩 ", BED, NOW).applied().redo?.note)
        }

        @Test
        fun `승인 뒤 문제를 발견하면 재청소로 돌리고 승인 시각을 지운다`() {
            val t = requestRedo(task(TaskStatus.APPROVED, approvedAt = NOW), RedoReason.ODOR, null, BED, NOW).applied()
            assertEquals(TaskStatus.REDO, t.status)
            assertNull(t.approvedAt)
        }

        @Test
        fun `제출 전 작업이나 이미 재청소 중인 작업은 재청소를 거절`() {
            for (status in listOf(TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS, TaskStatus.REDO)) {
                assertEquals(TaskChange.Refused(Refusal.NOT_SUBMITTED), requestRedo(task(status), RedoReason.DUST, null, BED, NOW), status.code)
            }
        }
    }

    @Test
    fun `객실의 현재 작업은 시작 전 작업, 없으면 가장 늦게 시작한 작업`() {
        val old = task().copy(id = "t-old", scan = ScanRecord(ScanSource.QR, at(-300), at(-270)))
        val recent = task().copy(id = "t-recent")
        val pending = assigned().copy(id = "t-next")
        assertEquals("t-recent", currentTask(listOf(recent, old))?.id)
        assertEquals("t-next", currentTask(listOf(old, pending, recent))?.id)
        assertNull(currentTask(emptyList()))
    }
}
