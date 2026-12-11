// 읽기: 지점 전체 또는 객실 하나의 현재 상태와, 지금 시각으로 다시 계산한 판정.
package com.roomproof.app

import com.roomproof.domain.ChecklistTemplate
import com.roomproof.domain.Finding
import com.roomproof.domain.Reservation
import com.roomproof.domain.Room
import com.roomproof.domain.RuleConfig
import com.roomproof.domain.Worker
import com.roomproof.domain.currentTask
import com.roomproof.domain.rules.EvalContext
import com.roomproof.domain.rules.arrivalFor
import com.roomproof.domain.rules.evaluateRoom
import com.roomproof.store.BranchStore
import com.roomproof.store.StoredTask
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Duration
import java.time.Instant

@Configuration
class AppConfig {
    /** 밀리초 단위 시계. DB(마이크로초)와 JSON에 같은 값으로 오가게 한다 */
    @Bean
    fun clock(): Clock = Clock.tick(Clock.systemUTC(), Duration.ofMillis(1))

    @Bean
    fun ruleConfig(): RuleConfig = RuleConfig.DEFAULT
}

data class RoomSnapshot(
    val room: Room,
    val task: StoredTask?, // 현재 작업
    val reservations: List<Reservation>,
    val findings: List<Finding>,
    val arrival: Reservation?, // 기준 예약: 이 청소가 맞춰야 할 입실 (arrivalFor)
)

data class RoomData(val now: Instant, val snapshot: RoomSnapshot, val templates: List<ChecklistTemplate>, val photoUrls: Map<String, String>)

data class BoardData(
    val branchId: String,
    val now: Instant,
    val seededAt: Instant?,
    val rooms: List<RoomSnapshot>,
    val workers: List<Worker>,
    val templates: List<ChecklistTemplate>,
    val photoUrls: Map<String, String>,
    val config: RuleConfig,
)

class NotFoundException(what: String) : RuntimeException("$what 을(를) 찾을 수 없습니다")

@Service
class BoardReader(private val store: BranchStore, private val clock: Clock, private val config: RuleConfig) {
    /** 여러 테이블을 한 시점으로 읽으려고 REPEATABLE READ를 쓴다 */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun board(branchId: String): BoardData {
        val now = clock.instant()
        val templates = store.templates()
        val reservations = store.reservations(branchId).groupBy { it.roomId }
        val tasks = store.tasks(branchId).groupBy { it.task.roomId }
        val rooms = store.rooms(branchId).map { snapshot(it, tasks[it.id].orEmpty(), reservations[it.id].orEmpty(), templates, now) }
        return BoardData(branchId, now, store.seededAt(), rooms, store.workers(branchId), templates, photoUrls(rooms, templates), config)
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun room(roomId: String): RoomData {
        val now = clock.instant()
        val room = store.room(roomId) ?: throw NotFoundException("객실 $roomId")
        val templates = store.templates()
        val snapshot = snapshot(room, store.tasksOfRoom(roomId), store.reservationsOfRoom(roomId), templates, now)
        return RoomData(now, snapshot, templates, photoUrls(listOf(snapshot), templates))
    }

    private fun snapshot(room: Room, tasks: List<StoredTask>, reservations: List<Reservation>, templates: List<ChecklistTemplate>, now: Instant): RoomSnapshot {
        val current = currentTask(tasks.map { it.task })?.let { task -> tasks.first { it.task.id == task.id } }
        val template = templates.firstOrNull { it.roomType == room.type }
        val ctx = EvalContext(now, room, current?.task, template, reservations, config)
        return RoomSnapshot(room, current, reservations, evaluateRoom(ctx), arrivalFor(ctx))
    }

    private fun photoUrls(rooms: List<RoomSnapshot>, templates: List<ChecklistTemplate>): Map<String, String> {
        val ids = rooms.flatMap { r -> r.task?.task?.let { t -> t.evidence.map { it.photoId } + t.checklist?.items.orEmpty().map { it.referencePhotoId } }.orEmpty() } +
            templates.flatMap { t -> t.items.map { it.referencePhotoId } }
        return store.photoUrls(ids)
    }
}
