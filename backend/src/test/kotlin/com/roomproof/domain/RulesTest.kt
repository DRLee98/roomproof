// 규칙 7종과 evaluateRoom 정렬 테스트. 프런트엔드 시절 TS 테스트와 같은 사례를 옮겼다.
package com.roomproof.domain

import com.roomproof.domain.rules.ArrivalOverdue
import com.roomproof.domain.rules.ArrivalRisk
import com.roomproof.domain.rules.DurationOutlier
import com.roomproof.domain.rules.EvidenceGaps
import com.roomproof.domain.rules.GuideNotSent
import com.roomproof.domain.rules.LateCheckout
import com.roomproof.domain.rules.arrivalFor
import com.roomproof.domain.rules.evaluateRoom
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RulesTest {
    @Nested
    inner class `arrival-overdue` {
        @Test
        fun `입실 시각이 20분 지났는데 시작 전이면 위험, 지난 분과 예약을 알린다`() {
            val f = ArrivalOverdue.evaluate(ctx(task(TaskStatus.ASSIGNED, scan = null, evidence = emptyList()), listOf(reservation(checkIn = at(-20)))))
            assertEquals(1, f.size)
            assertEquals(Severity.RISK, f[0].severity)
            assertEquals("finding.arrivalOverdue", f[0].reasonKey)
            assertEquals(mapOf("reservationId" to "res-1", "minutes" to 20), f[0].params)
        }

        @Test
        fun `입실 위험이던 객실은 입실 시각이 지나는 순간 입실 지연으로 넘어간다 (신호가 끊기지 않음)`() {
            val inProgress = task(TaskStatus.IN_PROGRESS, scan = ScanRecord(ScanSource.QR, at(-30)))
            val r = listOf(reservation(checkIn = at(1)))
            assertEquals(listOf(RuleId.ARRIVAL_RISK), evaluateRoom(ctx(inProgress, r)).map { it.ruleId })
            val atCheckIn = ctx(inProgress, listOf(reservation(checkIn = at(0))))
            assertEquals(listOf(RuleId.ARRIVAL_OVERDUE), evaluateRoom(atCheckIn).map { it.ruleId })
            assertEquals(0, evaluateRoom(atCheckIn).single().params["minutes"])
        }

        @Test
        fun `제출됐어도 승인 전이면 검토 전 단계로 남는다 (손님이 기다리는 방이 목록에서 사라지지 않음)`() {
            val f = ArrivalOverdue.evaluate(ctx(task(TaskStatus.SUBMITTED), listOf(reservation(checkIn = at(-20)))))
            assertEquals(Severity.RISK, f.single().severity)
            assertEquals("finding.arrivalOverdueReview", f.single().reasonKey)
            assertEquals(mapOf("reservationId" to "res-1", "minutes" to 20), f.single().params)
        }

        @Test
        fun `승인된 객실은 입실 시각이 지나도 신호 없음`() {
            assertEquals(0, ArrivalOverdue.evaluate(ctx(task(TaskStatus.APPROVED), listOf(reservation(checkIn = at(-20))))).size)
        }

        @Test
        fun `재청소 요청 상태도 미완료로 본다`() {
            assertEquals(1, ArrivalOverdue.evaluate(ctx(task(TaskStatus.REDO), listOf(reservation(checkIn = at(-20))))).size)
        }

        @Test
        fun `입실 뒤 6시간까지만 알리고 그 뒤에는 거둔다`() {
            val assigned = task(TaskStatus.ASSIGNED, scan = null, evidence = emptyList())
            assertEquals(1, ArrivalOverdue.evaluate(ctx(assigned, listOf(reservation(checkIn = at(-359))))).size)
            assertEquals(0, ArrivalOverdue.evaluate(ctx(assigned, listOf(reservation(checkIn = at(-360))))).size)
        }

        @Test
        fun `이미 퇴실 시각이 지난 예약은 보지 않는다`() {
            val dayUse = reservation(checkIn = at(-120), checkOut = at(-10))
            assertEquals(0, ArrivalOverdue.evaluate(ctx(task(TaskStatus.ASSIGNED), listOf(dayUse))).size)
        }

        @Test
        fun `입실 시각 전이면 이 규칙은 신호 없음 (입실 위험의 몫)`() {
            assertEquals(0, ArrivalOverdue.evaluate(ctx(task(TaskStatus.IN_PROGRESS), listOf(reservation(checkIn = at(30))))).size)
        }

        @Test
        fun `지난 예약이 여럿이면 가장 최근 입실을 본다`() {
            val older = reservation(id = "res-old", checkIn = at(-300))
            val recent = reservation(id = "res-recent", checkIn = at(-15))
            val f = ArrivalOverdue.evaluate(ctx(task(TaskStatus.ASSIGNED), listOf(recent, older)))
            assertEquals("res-recent", f.single().params["reservationId"])
            assertEquals(15, f.single().params["minutes"])
        }
    }

    @Nested
    inner class `기준 예약` {
        private val passed = reservation(id = "res-passed", checkIn = at(-20), guideDueAt = at(-140), guideSentAt = at(-140))
        private val upcoming = reservation(id = "res-next", checkIn = at(240), checkOut = at(1440))

        @Test
        fun `승인 전이면 입실 시각이 지난 예약을 가리킨다 (시작 전, 청소 중, 재청소, 제출)`() {
            for (status in listOf(TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS, TaskStatus.REDO, TaskStatus.SUBMITTED)) {
                assertEquals("res-passed", arrivalFor(ctx(task(status), listOf(upcoming, passed)))?.id, status.code)
            }
        }

        @Test
        fun `작업이 없어도 지난 입실을 가리킨다 (입실 지연과 같은 대상)`() {
            assertEquals("res-passed", arrivalFor(ctx(null, listOf(passed)))?.id)
        }

        @Test
        fun `승인됐고 안내도 보냈으면 다음 입실로 넘어가고, 다음 입실이 없으면 없다`() {
            assertEquals("res-next", arrivalFor(ctx(task(TaskStatus.APPROVED), listOf(passed, upcoming)))?.id)
            assertNull(arrivalFor(ctx(task(TaskStatus.APPROVED), listOf(passed))))
        }

        @Test
        fun `승인됐어도 안내를 안 보냈으면 지난 입실을 가리킨다 (안내 미발송이 그 예약을 말함), 입실 지연은 아님`() {
            val noGuide = passed.copy(guideSentAt = null)
            val c = ctx(task(TaskStatus.APPROVED), listOf(noGuide, upcoming))
            assertEquals("res-passed", arrivalFor(c)?.id)
            assertEquals(0, ArrivalOverdue.evaluate(c).size)
        }

        @Test
        fun `지난 입실이 없으면 다음 입실`() {
            assertEquals("res-next", arrivalFor(ctx(task(TaskStatus.ASSIGNED), listOf(upcoming)))?.id)
        }

        @Test
        fun `입실 지연 기간(6시간)이 지나면 지난 입실을 놓고 다음 입실로`() {
            val long = reservation(id = "res-long", checkIn = at(-360), checkOut = at(600), guideSentAt = at(-400))
            assertEquals("res-next", arrivalFor(ctx(task(TaskStatus.SUBMITTED), listOf(long, upcoming)))?.id)
        }

        @Test
        fun `6시간이 지나도 안내를 안 보냈으면 체크인 마감까지 그 예약이 기준, 입실 지연은 아님`() {
            val long = reservation(id = "res-long", checkIn = at(-360), checkOut = at(600), guideDueAt = at(-420))
            val c = ctx(task(TaskStatus.SUBMITTED), listOf(long, upcoming))
            assertEquals("res-long", arrivalFor(c)?.id)
            assertEquals(0, ArrivalOverdue.evaluate(c).size)
            assertEquals(listOf("res-long"), GuideNotSent.evaluate(c).map { it.params["reservationId"] })
        }

        @Test
        fun `입실 지연 판정이 있으면 늘 기준 예약과 같은 예약을 가리킨다`() {
            for (status in listOf(TaskStatus.ASSIGNED, TaskStatus.SUBMITTED)) {
                val c = ctx(task(status), listOf(upcoming, passed))
                assertEquals(arrivalFor(c)?.id, ArrivalOverdue.evaluate(c).single().params["reservationId"])
            }
        }
    }

    @Nested
    inner class `arrival-risk` {
        @Test
        fun `입실 60분 전인데 진행 중이면 위험`() {
            val f = ArrivalRisk.evaluate(ctx(task(TaskStatus.IN_PROGRESS), listOf(reservation(checkIn = at(45)))))
            assertEquals(1, f.size)
            assertEquals(Severity.RISK, f[0].severity)
            assertEquals(mapOf("reservationId" to "res-1", "minutes" to 45), f[0].params)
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
        fun `체크인 6시간 뒤라도 그날 체크인 마감(밤 12시) 전이면 계속 위험`() {
            // NOW = KST 14:00, 체크인 KST 08:00
            val r = reservation(checkIn = at(-360), checkOut = at(1440), guideDueAt = at(-540))
            assertEquals(1, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }

        @Test
        fun `체크인 마감이 지나면 투숙 중이어도 신호 없음`() {
            // 어제 KST 15:00 체크인 → 마감은 오늘 KST 00:00
            val r = reservation(checkIn = at(-23 * 60), checkOut = at(1440), guideDueAt = at(-24 * 60))
            assertEquals(0, GuideNotSent.evaluate(ctx(reservations = listOf(r))).size)
        }

        @Test
        fun `마감 시각 정각에 거둔다`() {
            val r = reservation(checkIn = at(-23 * 60 + 14 * 60 - 1), guideDueAt = at(-600))
            val cutoff = checkInDeadline(r, RuleConfig.DEFAULT)
            assertEquals(at(10 * 60), cutoff) // 오늘 KST 24:00
            val justBefore = ctx(reservations = listOf(r)).copy(now = cutoff.minusSeconds(1))
            assertEquals(1, GuideNotSent.evaluate(justBefore).size)
            assertEquals(0, GuideNotSent.evaluate(justBefore.copy(now = cutoff)).size)
        }

        @Test
        fun `마감보다 늦은 체크인이면 체크인 시각까지 알린다`() {
            val late = RuleConfig.DEFAULT.copy(checkInCutoffHour = 13) // 체크인 KST 14:30 > 마감 13:00
            val r = reservation(checkIn = at(30), guideDueAt = at(-10))
            assertEquals(at(30), checkInDeadline(r, late))
        }

        @Test
        fun `발송 예정 시각부터 1시간마다 다시 알림 번호가 올라간다`() {
            fun reminderAt(dueMinutesAgo: Int) =
                GuideNotSent.evaluate(ctx(reservations = listOf(reservation(guideDueAt = at(-dueMinutesAgo))))).single().params["reminder"]
            assertEquals(0, reminderAt(59))
            assertEquals(1, reminderAt(60))
            assertEquals(2, reminderAt(150))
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
        fun `작업을 마치고 2분 안에 한꺼번에 찍어도 신호 없음`() {
            val ev = listOf(evidence("bed", -1.5), evidence("bath", -1.0), evidence("trash", -0.5))
            assertEquals(0, EvidenceGaps.evaluate(ctx(task(evidence = ev))).size)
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

        // 지난 회차(-60~-45분) 사진 셋, -35분에 욕실만 다시 요청, -30분에 다시 시작
        private val bathOnly = listOf(RedoRequest(RedoReason.BATHROOM_WET, null, at(-35), listOf("bath")))
        private val firstRound = listOf(evidence("bed", -55), evidence("bath", -50), evidence("trash", -46))

        @Test
        fun `일부 항목만 다시 하는 회차는 그 항목 사진만 있으면 된다`() {
            val t = task(evidence = firstRound + evidence("bath", -10), redoHistory = bathOnly)
            assertEquals(0, EvidenceGaps.evaluate(ctx(t)).size)
            assertEquals(setOf("bath"), t.requiredItemIds(template.items))
            assertEquals(mapOf("bed" to at(-55), "trash" to at(-46)), t.carriedEvidence(template.items).mapValues { it.value.capturedAt })
        }

        @Test
        fun `일부 항목만 다시 하는 회차에서 그 항목 사진이 없으면 누락 1장`() {
            val f = EvidenceGaps.evaluate(ctx(task(evidence = firstRound, redoHistory = bathOnly)))
            assertEquals(listOf("finding.evidenceMissing" to 1), f.map { it.reasonKey to it.params["count"] })
        }

        @Test
        fun `요청한 뒤 아직 다시 시작하지 않았으면 재청소 회차가 아니다`() {
            val t = task(TaskStatus.REDO, scan = ScanRecord(ScanSource.QR, at(-60), at(-45)), evidence = firstRound, redoHistory = bathOnly)
            assertNull(t.redoRound())
            assertEquals(setOf("bed", "bath", "trash"), t.requiredItemIds(template.items))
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
        fun `일부 항목만 다시 한 회차는 걸린 시간을 보지 않고, 전체를 다시 한 회차는 본다`() {
            val partial = listOf(RedoRequest(RedoReason.DUST, null, at(-10), listOf("bath")))
            val whole = listOf(RedoRequest(RedoReason.DUST, null, at(-10), listOf("bed", "bath", "trash")))
            val fast = ScanRecord(ScanSource.QR, at(-5), at(0))
            assertEquals(0, DurationOutlier.evaluate(ctx(task(scan = fast, redoHistory = partial))).size)
            assertEquals(listOf(RuleId.TOO_FAST), DurationOutlier.evaluate(ctx(task(scan = fast, redoHistory = whole))).map { it.ruleId })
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
