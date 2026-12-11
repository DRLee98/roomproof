// 실시간 알림: 객실 상태가 바뀌면 지점 구독자 모두에게 그 객실의 새 상태를 보낸다.
//
// 순서 보장: 번호(seq)를 매기고 상태를 읽고 보내는 일을 한 잠금 안에서 한다. 그래서 번호가 큰 이벤트는
// 항상 더 나중에 읽은 상태다. 화면은 객실마다 번호가 더 큰 것만 적용하면 되고, 전체 상태(snapshot)도
// 같은 잠금 안에서 읽어 그 시점의 번호를 함께 준다.
// 한 서버 인스턴스를 가정한다. 여러 대로 늘리면 번호를 DB 시퀀스로, 전달을 외부 브로커로 바꿔야 한다.
package com.roomproof.realtime

import com.roomproof.api.BoardDto
import com.roomproof.api.BoardEventDto
import com.roomproof.api.FindingDto
import com.roomproof.api.RoomStateDto
import com.roomproof.api.roomDtos
import com.roomproof.api.toDto
import com.roomproof.app.BoardReader
import com.roomproof.app.RoomRef
import org.slf4j.LoggerFactory
import org.springframework.messaging.handler.annotation.DestinationVariable
import org.springframework.messaging.simp.SimpMessagingTemplate
import org.springframework.messaging.simp.annotation.SubscribeMapping
import org.springframework.stereotype.Controller
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

fun boardTopic(branchId: String) = "/topic/branches/$branchId"

@Component
class BoardPublisher(private val reader: BoardReader, private val messaging: SimpMessagingTemplate) {
    private val lock = ReentrantLock()

    /** 서버를 다시 켜도 번호가 줄지 않게 시각에서 시작한다 */
    private var seq = System.currentTimeMillis()

    /** 객실마다 마지막으로 알린, 시간이 흐르면 바뀌는 값(판정, 기준 예약). 그것이 바뀐 객실만 골라 알리는 데 쓴다 */
    private val lastSent = HashMap<String, Pair<List<FindingDto>, String?>>()

    private fun RoomStateDto.timed() = findings to arrivalId

    fun snapshot(branchId: String): BoardDto = lock.withLock { reader.board(branchId).toDto(seq) }

    fun publishRoom(ref: RoomRef): BoardEventDto = lock.withLock {
        val state = reader.room(ref.roomId).toDto()
        lastSent[state.room.id] = state.timed()
        send(ref.branchId, BoardEventDto("room", ++seq, state))
    }

    fun publishReset(branchId: String): BoardEventDto = lock.withLock {
        lastSent.clear()
        send(branchId, BoardEventDto("reset", ++seq))
    }

    /**
     * 지금 시각으로 다시 판정해, 마지막으로 알린 것과 판정이나 기준 예약이 달라진 객실만 보낸다. 보낸 객실 수를 돌려준다.
     * 기준 예약도 본다: 승인된 객실은 입실 시각이 지나면 판정 변화 없이 다음 입실로 넘어간다
     */
    fun refreshFindings(branchId: String): Int = lock.withLock {
        val changed = reader.board(branchId).roomDtos().filter { lastSent[it.room.id] != it.timed() }
        changed.forEach {
            lastSent[it.room.id] = it.timed()
            send(branchId, BoardEventDto("room", ++seq, it))
        }
        changed.size
    }

    private fun send(branchId: String, event: BoardEventDto): BoardEventDto {
        messaging.convertAndSend(boardTopic(branchId), event)
        return event
    }
}

/** 웹소켓으로 받는 전체 상태. 이벤트 토픽을 먼저 구독한 뒤 구독하면 빠지는 변경 없이 이어 받는다 */
@Controller
class BoardSubscriptions(private val publisher: BoardPublisher) {
    @SubscribeMapping("/branches/{branchId}/board")
    fun board(@DestinationVariable branchId: String): BoardDto = publisher.snapshot(branchId)
}

/** 시각 규칙(입실 위험, 안내 미발송, 체크아웃 지연)은 아무도 손대지 않아도 바뀐다. 그래서 주기적으로 다시 판정한다 */
@Component
class FindingsTicker(private val publisher: BoardPublisher, private val branches: DemoBranches) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Scheduled(fixedRateString = "\${roomproof.findings-refresh-ms:60000}", initialDelayString = "\${roomproof.findings-refresh-ms:60000}")
    fun tick() {
        for (branchId in branches.ids) {
            try {
                val sent = publisher.refreshFindings(branchId)
                if (sent > 0) log.debug("{}: 판정이 바뀐 객실 {}곳 알림", branchId, sent)
            } catch (e: Exception) {
                log.warn("{}: 판정 갱신 실패", branchId, e) // 다음 주기에 다시 시도한다
            }
        }
    }
}

/** 판정을 갱신할 지점. 데모는 한 지점이다 */
@Component
class DemoBranches {
    val ids: List<String> = listOf(com.roomproof.seed.DEMO_BRANCH_ID)
}
