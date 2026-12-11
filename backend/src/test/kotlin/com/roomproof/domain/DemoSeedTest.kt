// 데모 데이터 테스트: 시연 시각과 무관하게 같은 예외 장면이 나오는지, 참조가 모두 이어지는지.
package com.roomproof.domain

import com.roomproof.domain.rules.EvalContext
import com.roomproof.domain.rules.evaluateRoom
import com.roomproof.seed.DEMO_BRANCH_ID
import com.roomproof.seed.SeedData
import com.roomproof.seed.buildSeed
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DemoSeedTest {
    /** 객실마다 기대하는 예외 (reasonKey). 적지 않은 객실은 예외가 없어야 한다 */
    private val expected = mapOf(
        "203" to listOf("finding.arrivalRisk"),
        "304" to listOf("finding.guideNotSent"),
        "401" to listOf("finding.tooSlow"),
        "402" to listOf("finding.lateCheckout"),
        "403" to listOf("finding.evidenceFile", "finding.evidenceMissing"),
        "502" to listOf("finding.evidenceBurst"),
        "503" to listOf("finding.tooFast"),
        "504" to listOf("finding.arrivalOverdue"),
    )

    private fun findings(seed: SeedData, now: Instant): Map<String, List<Finding>> =
        seed.rooms.associate { room ->
            room.name to evaluateRoom(
                EvalContext(
                    now = now,
                    room = room,
                    task = currentTask(seed.tasks.filter { it.roomId == room.id }),
                    template = seed.templates.firstOrNull { it.roomType == room.type },
                    reservations = seed.reservations.filter { it.roomId == room.id },
                    config = RuleConfig.DEFAULT,
                ),
            )
        }

    // KST 09:00, 13:43, 14:09:59(10분 경계 직전), 23:55
    @ParameterizedTest
    @ValueSource(strings = ["2026-12-12T00:00:00Z", "2026-12-12T04:43:00Z", "2026-12-12T05:09:59Z", "2026-12-12T14:55:00Z"])
    fun `객실별 예외가 기대와 같다`(iso: String) {
        val now = Instant.parse(iso)
        val scene = findings(buildSeed(now), now).mapValues { (_, f) -> f.map { it.reasonKey }.sorted() }
        assertEquals(scene.keys.associateWith { expected[it] ?: emptyList() }, scene)
    }

    @Test
    fun `seededAt은 10분 단위로 내린다`() {
        val seed = buildSeed(Instant.parse("2026-12-12T04:40:00Z"))
        assertEquals(Instant.parse("2026-12-12T04:40:00Z"), seed.seededAt)
        assertEquals(seed.seededAt, buildSeed(Instant.parse("2026-12-12T04:49:59Z")).seededAt)
    }

    @Test
    fun `규칙 7종과 작업 상태 5종이 모두 한 번 이상 나온다`() {
        val now = Instant.parse("2026-12-12T04:43:00Z")
        val seed = buildSeed(now)
        assertEquals(RuleId.entries.toSet(), findings(seed, now).values.flatten().map { it.ruleId }.toSet())
        assertEquals(TaskStatus.entries.toSet(), seed.tasks.map { it.status }.toSet())
    }

    @Test
    fun `참조가 모두 이어진다`() {
        val seed = buildSeed(Instant.parse("2026-12-12T04:43:00Z"))
        val roomIds = seed.rooms.map { it.id }.toSet()
        val workerIds = seed.workers.map { it.id }.toSet()
        val photoIds = seed.photos.map { it.id }.toSet()
        for (ids in listOf(seed.rooms.map { it.id }, seed.workers.map { it.id }, seed.reservations.map { it.id }, seed.tasks.map { it.id }, seed.photos.map { it.id })) {
            assertEquals(ids.size, ids.toSet().size)
        }
        assertTrue(seed.rooms.all { it.branchId == DEMO_BRANCH_ID } && seed.workers.all { it.branchId == DEMO_BRANCH_ID })
        assertTrue(seed.reservations.all { it.roomId in roomIds })
        assertTrue(seed.tasks.all { it.roomId in roomIds && it.workerId in workerIds })
        for (task in seed.tasks) {
            assertEquals(task.scan != null, task.checklist != null, task.id)
            val items = task.checklist?.items?.map { it.id }?.toSet() ?: emptySet()
            assertTrue(task.evidence.all { it.itemId in items && it.photoId in photoIds }, task.id)
        }
        assertTrue(seed.templates.flatMap { it.items }.all { it.referencePhotoId in photoIds })
    }

    @Test
    fun `같은 now로 두 번 만들면 같은 데이터`() {
        val now = Instant.parse("2026-12-12T04:43:00Z")
        assertEquals(buildSeed(now), buildSeed(now))
    }
}
