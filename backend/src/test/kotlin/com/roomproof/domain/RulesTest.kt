// 규칙 6종과 evaluateRoom 정렬 테스트. 프런트엔드 시절 TS 테스트와 같은 사례를 옮겼다.
package com.roomproof.domain

import com.roomproof.domain.rules.ArrivalRisk
import com.roomproof.domain.rules.DurationOutlier
import com.roomproof.domain.rules.EvidenceGaps
import com.roomproof.domain.rules.GuideNotSent
import com.roomproof.domain.rules.LateCheckout
import com.roomproof.domain.rules.evaluateRoom
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RulesTest {
    @Nested
    inner class `arrival-risk` {
        @Test
        fun `입실 60분 전인데 진행 중이면 위험`() {
            val f = ArrivalRisk.evaluate(ctx(task(TaskStatus.IN_PROGRESS), listOf(reservation(checkIn = at(45)))))
            assertEquals(1, f.size)
            assertEquals(Severity.RISK, f[0].severity)
            assertEquals(45, f[0].params["minutes"])
        }

        @Test
        fun `작업이 아예 없어도 위험`() {
            assertEquals(1, ArrivalRisk.evaluate(ctx(reservations = listOf(reservation(checkIn = at(30))))).size)
        }

        @Test
        fun `재청소 요청 상태도 미완료로 본다`() {
            assertEquals(1, ArrivalRisk.evaluate(ctx(task(TaskStatus.REDO), listOf(reservation(checkIn = at(30))))).size)
        }

        @Test
        fun `제출됐으면 신호 없음`() {
            assertEquals(0, ArrivalRisk.evaluate(ctx(task(), listOf(reservation(checkIn = at(30))))).size)
        }

        @Test
        fun `입실까지 여유가 있으면 신호 없음`() {
            assertEquals(0, ArrivalRisk.evaluate(ctx(task(TaskStatus.ASSIGNED), listOf(reservation(checkIn = at(61))))).size)
        }

        @Test
        fun `이미 입실한 예약은 다음 입실로 보지 않는다`() {
            assertEquals(0, ArrivalRisk.evaluate(ctx(reservations = listOf(reservation(checkIn = at(-10))))).size)
        }
    }

    @Nested
    inner class `guide-not-sent` {
        @Test
        fun `예정 시각이 지났고 발송 기록이 없으면 위험`() {
            val f = GuideNotSent.evaluate(ctx(reservations = listOf(reservation(guideDueAt = at(-20)))))
            assertEquals(1, f.size)
            assertEquals(20, f[0].params["overdueMinutes"])
        }

        @Test
        fun `발송했으면 신호 없음`() {
            val r = reservation(guideDueAt = at(-20), guideSentAt = at(-25))
            assertEquals(0, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }

        @Test
        fun `예정 시각 전이면 신호 없음`() {
            assertEquals(0, GuideNotSent.evaluate(ctx(reservations = listOf(reservation(guideDueAt = at(10))))).size)
        }

        @Test
        fun `이미 끝난 숙박은 무시`() {
            val r = reservation(checkIn = at(-2000), checkOut = at(-60), guideDueAt = at(-2100))
            assertEquals(0, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }

        @Test
        fun `체크인 직후(유예 6시간 이내)에는 계속 위험`() {
            val r = reservation(checkIn = at(-60), guideDueAt = at(-240))
            assertEquals(1, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }

        @Test
        fun `체크인 후 유예 시간이 지나면 투숙 중이어도 신호 없음`() {
            val r = reservation(checkIn = at(-360), checkOut = at(1440), guideDueAt = at(-540))
            assertEquals(0, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }
    }

    @Nested
    inner class `late-checkout` {
        private val staying = reservation(id = "prev", checkIn = at(-1440), checkOut = at(-30), guideDueAt = at(-1500), guideSentAt = at(-1500))

        @Test
        fun `미퇴실이고 다음 입실 90분 이내면 주의`() {
            val f = LateCheckout.evaluate(ctx(reservations = listOf(staying, reservation(checkIn = at(80)))))
            assertEquals(1, f.size)
            assertEquals(mapOf<String, Any>("overdueMinutes" to 30, "minutesUntilNext" to 80), f[0].params)
        }

        @Test
        fun `퇴실 기록이 있으면 신호 없음`() {
            val left = staying.copy(actualCheckOut = at(-40))
            assertEquals(0, LateCheckout.evaluate(ctx(reservations = listOf(left, reservation(checkIn = at(80))))).size)
        }

        @Test
        fun `다음 입실이 멀면 신호 없음`() {
            assertEquals(0, LateCheckout.evaluate(ctx(reservations = listOf(staying, reservation(checkIn = at(200))))).size)
        }

        @Test
        fun `다음 예약이 없으면 신호 없음`() {
            assertEquals(0, LateCheckout.evaluate(ctx(reservations = listOf(staying))).size)
        }

        @Test
        fun `직전 투숙은 퇴실했고 더 오래된 예약만 퇴실 기록이 없으면 신호 없음`() {
            val old = reservation(id = "old", checkIn = at(-4320), checkOut = at(-2880), guideDueAt = at(-4400))
            val left = staying.copy(actualCheckOut = at(-40))
            assertEquals(0, LateCheckout.evaluate(ctx(reservations = listOf(old, left, reservation(checkIn = at(80))))).size)
        }

        @Test
        fun `예약 순서와 무관하게 직전 투숙의 지연 시간을 보고`() {
            val old = reservation(id = "old", checkIn = at(-4320), checkOut = at(-2880), guideDueAt = at(-4400), actualCheckOut = at(-2900))
            val f = LateCheckout.evaluate(ctx(reservations = listOf(reservation(checkIn = at(80)), staying, old)))
            assertEquals(30, f[0].params["overdueMinutes"])
        }
    }

    @Nested
    inner class `evidence-gaps` {
        @Test
        fun `정상 작업은 신호 없음`() {
            assertEquals(0, EvidenceGaps.evaluate(ctx(task())).size)
        }

        @Test
        fun `항목 사진이 빠지면 누락 신호`() {
            val f = EvidenceGaps.evaluate(ctx(task(evidence = listOf(evidence("bed", -20), evidence("bath", -10)))))
            assertEquals(listOf("finding.evidenceMissing" to 1), f.map { it.reasonKey to it.params["count"] })
        }

        @Test
        fun `파일 업로드 사진이 있으면 신호`() {
            val ev = listOf(evidence("bed", -25), evidence("bath", -15, CaptureVia.FILE), evidence("trash", -2))
            assertEquals(listOf("finding.evidenceFile"), EvidenceGaps.evaluate(ctx(task(evidence = ev))).map { it.reasonKey })
        }

        @Test
        fun `사진이 2분 안에 몰려 있으면 몰아찍기 신호`() {
            val ev = listOf(evidence("bed", -1.5), evidence("bath", -1.0), evidence("trash", -0.5))
            assertEquals(listOf("finding.evidenceBurst"), EvidenceGaps.evaluate(ctx(task(evidence = ev))).map { it.reasonKey })
        }

        @Test
        fun `제출 전 작업은 평가하지 않는다`() {
            assertEquals(0, EvidenceGaps.evaluate(ctx(task(TaskStatus.IN_PROGRESS, evidence = emptyList()))).size)
        }

        @Test
        fun `시작한 뒤 템플릿에 항목이 늘어도 고정본 기준으로 판정 (누락 아님)`() {
            val locked = task(checklist = lockChecklist(template, NOW))
            val v2 = template.copy(version = 2, items = template.items + ChecklistItem("fridge", "item.fridge", "ref-fridge"))
            assertEquals(0, EvidenceGaps.evaluate(ctx(locked, template = v2)).size)
        }

        @Test
        fun `시작한 뒤 템플릿에서 항목이 빠져도 고정본 기준으로 누락을 잡고 버전을 남긴다`() {
            val locked = task(checklist = lockChecklist(template, NOW), evidence = listOf(evidence("bed", -20), evidence("bath", -10)))
            val v2 = template.copy(version = 2, items = template.items.filter { it.id != "trash" })
            val f = EvidenceGaps.evaluate(ctx(locked, template = v2))
            assertEquals(listOf(Triple<String, Any?, Any?>("finding.evidenceMissing", 1, 1)), f.map { Triple(it.reasonKey, it.params["count"], it.params["version"]) })
        }

        @Test
        fun `승인했거나 재청소를 보낸 작업은 신호 없음 (매니저가 이미 봄)`() {
            val gappy = listOf(evidence("bed", -20), evidence("bath", -10, CaptureVia.FILE))
            assertTrue(EvidenceGaps.evaluate(ctx(task(evidence = gappy))).isNotEmpty())
            for (status in listOf(TaskStatus.APPROVED, TaskStatus.REDO)) {
                assertEquals(0, EvidenceGaps.evaluate(ctx(task(status, evidence = gappy))).size, status.code)
            }
        }

        @Test
        fun `고정본도 템플릿도 없으면 평가하지 않는다`() {
            assertEquals(0, EvidenceGaps.evaluate(ctx(task(evidence = emptyList()), template = null)).size)
        }

        @Test
        fun `재청소 회차를 다시 시작하기 전에 찍은 사진은 판정에서 빠진다`() {
            // 회차 시작 -30분. -40분 사진은 지난 회차라 침대 사진이 빠진 것으로 본다
            val ev = listOf(evidence("bed", -40), evidence("bath", -15), evidence("trash", -2))
            val f = EvidenceGaps.evaluate(ctx(task(evidence = ev)))
            assertEquals(listOf("finding.evidenceMissing" to 1), f.map { it.reasonKey to it.params["count"] })
        }
    }

    @Nested
    inner class `too-fast, too-slow` {
        private fun finished(start: Int) = task(scan = ScanRecord(ScanSource.QR, at(start), at(0)))

        @Test
        fun `기준(30분)의 0_5배 미만이면 too-fast 주의`() {
            val f = DurationOutlier.evaluate(ctx(finished(-14)))
            assertEquals(RuleId.TOO_FAST, f[0].ruleId)
            assertEquals(Severity.WARN, f[0].severity)
            assertEquals(mapOf<String, Any>("minutes" to 14, "baseline" to 30), f[0].params)
        }

        @Test
        fun `기준의 2배 초과면 too-slow 정보`() {
            val f = DurationOutlier.evaluate(ctx(finished(-61)))
            assertEquals(RuleId.TOO_SLOW, f[0].ruleId)
            assertEquals(Severity.INFO, f[0].severity)
        }

        @Test
        fun `경계값(정확히 0_5배, 2배)은 신호 없음`() {
            for (start in listOf(-15, -60)) assertEquals(0, DurationOutlier.evaluate(ctx(finished(start))).size, "$start")
        }

        @Test
        fun `검토 대기일 때만 - 승인·재청소 작업은 너무 빠르거나 느려도 신호 없음`() {
            val fast = ScanRecord(ScanSource.QR, at(-10), at(0))
            assertEquals(1, DurationOutlier.evaluate(ctx(task(scan = fast))).size)
            for (status in listOf(TaskStatus.APPROVED, TaskStatus.REDO)) {
                assertEquals(0, DurationOutlier.evaluate(ctx(task(status, scan = fast))).size, status.code)
            }
        }

        @Test
        fun `제출 전(endedAt 없음)은 계산하지 않는다`() {
            assertEquals(0, DurationOutlier.evaluate(ctx(task(scan = ScanRecord(ScanSource.QR, at(-5))))).size)
        }
    }

    @Test
    fun `evaluateRoom은 여러 신호를 심각도순(risk, warn, info)으로 정렬`() {
        val slowFileTask = task(
            scan = ScanRecord(ScanSource.QR, at(-70), at(0)),
            evidence = listOf(evidence("bed", -60, CaptureVia.FILE), evidence("bath", -30), evidence("trash", -5)),
        )
        val f = evaluateRoom(ctx(slowFileTask, listOf(reservation(guideDueAt = at(-5)))))
        assertEquals(listOf(RuleId.GUIDE_NOT_SENT, RuleId.EVIDENCE_GAPS, RuleId.TOO_SLOW), f.map { it.ruleId })
    }
}
