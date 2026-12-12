// 쓰기: 청소자와 매니저의 행동을 도메인 규칙으로 검사하고 저장한다.
// 알림(웹소켓)은 커밋이 끝난 뒤 호출한 쪽(컨트롤러)이 보낸다. 커밋 전에 보내면 아직 없는 상태를 알리게 된다.
package com.roomproof.app

import com.roomproof.domain.CaptureVia
import com.roomproof.domain.CleaningTask
import com.roomproof.domain.Coded
import com.roomproof.domain.RedoReason
import com.roomproof.domain.ScanSource
import com.roomproof.domain.TaskChange
import com.roomproof.domain.addEvidence
import com.roomproof.domain.approveTask
import com.roomproof.domain.currentTask
import com.roomproof.domain.requestRedo
import com.roomproof.domain.startTask
import com.roomproof.domain.submitTask
import com.roomproof.seed.buildSeed
import com.roomproof.store.BranchStore
import com.roomproof.store.StoredTask
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.ApplicationRunner
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.util.UUID

/** 바뀐 객실. 이 객실의 새 상태를 지점 구독자에게 알린다 */
data class RoomRef(val branchId: String, val roomId: String)

/** 도메인 규칙이 거절한 행동. 코드는 화면이 번역해 보여 준다 */
class RefusedException(val refusal: Coded) : RuntimeException(refusal.code)

/** 배정받지 않은 청소자의 행동. 로그인이 없는 데모라 보안이 아니라 실수 방지다 */
enum class AccessRefusal(override val code: String) : Coded {
    NOT_ASSIGNED("not-assigned"),
    NO_TASK("no-task"), // 객실에 오늘 청소 작업이 없다
}

@Service
class TaskCommands(private val store: BranchStore, private val clock: Clock) {
    /** 문 앞 QR·NFC: 객실을 가리키므로 그 객실의 현재 작업을 찾아 시작한다 */
    @Transactional
    fun scan(roomId: String, workerId: String, source: ScanSource): RoomRef {
        val room = store.room(roomId) ?: throw NotFoundException("객실 $roomId")
        val tasks = store.tasksOfRoom(roomId)
        val current = currentTask(tasks.map { it.task }) ?: throw RefusedException(AccessRefusal.NO_TASK)
        val stored = tasks.first { it.task.id == current.id }
        val template = store.templates().firstOrNull { it.roomType == room.type } ?: throw NotFoundException("${room.type.code} 점검표")
        apply(stored, workerId) { task, now -> startTask(task, source, template, now) }
        return RoomRef(room.branchId, room.id)
    }

    /** 항목 사진: 사진을 저장하고 증빙으로 붙인다. 거절되면 사진도 남기지 않는다(같은 트랜잭션) */
    @Transactional
    fun addPhoto(taskId: String, workerId: String, itemId: String, via: CaptureVia, contentType: String, bytes: ByteArray): RoomRef {
        val stored = load(taskId)
        val photoId = "ph-${UUID.randomUUID()}"
        store.insertPhoto(photoId, contentType, bytes)
        return apply(stored, workerId) { task, now -> addEvidence(task, itemId, photoId, via, now) }
    }

    @Transactional
    fun submit(taskId: String, workerId: String): RoomRef = apply(load(taskId), workerId) { task, now -> submitTask(task, now) }

    @Transactional
    fun approve(taskId: String): RoomRef = apply(load(taskId), null) { task, now -> approveTask(task, now) }

    @Transactional
    fun redo(taskId: String, reason: RedoReason, note: String?, itemIds: List<String>): RoomRef =
        apply(load(taskId), null) { task, now -> requestRedo(task, reason, note, itemIds, now) }

    private fun load(taskId: String): StoredTask = store.task(taskId) ?: throw NotFoundException("작업 $taskId")

    /** workerId가 있으면 청소자 행동: 배정된 청소자만 할 수 있다 */
    private fun apply(stored: StoredTask, workerId: String?, action: (CleaningTask, Instant) -> TaskChange): RoomRef {
        if (workerId != null && stored.task.workerId != workerId) throw RefusedException(AccessRefusal.NOT_ASSIGNED)
        when (val result = action(stored.task, clock.instant())) {
            is TaskChange.Applied -> if (result.task != stored.task) store.saveTask(stored, result.task)
            is TaskChange.Refused -> throw RefusedException(result.refusal)
        }
        val room = store.room(stored.task.roomId) ?: throw NotFoundException("객실 ${stored.task.roomId}")
        return RoomRef(room.branchId, room.id)
    }
}

@Service
class DemoData(private val store: BranchStore, private val clock: Clock) {
    /** 지금 시각 기준으로 데모 장면을 다시 만든다 */
    @Transactional
    fun reset() = store.replaceAll(buildSeed(clock.instant()))

    @Transactional
    fun seedIfEmpty(): Boolean {
        if (store.seededAt() != null) return false
        store.replaceAll(buildSeed(clock.instant()))
        return true
    }
}

@Component
class SeedOnStartup(private val demo: DemoData) : ApplicationRunner {
    override fun run(args: ApplicationArguments) {
        demo.seedIfEmpty()
    }
}
