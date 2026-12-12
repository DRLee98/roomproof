// 쓰기: 예약에 대한 매니저 행동. 지금은 앱 밖(문자·메신저)으로 보낸 출입 안내를 "보냄"으로 남기는 것 하나다.
package com.roomproof.app

import com.roomproof.store.BranchStore
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock

@Service
class ReservationCommands(private val store: BranchStore, private val clock: Clock) {
    /** 출입 안내를 보냈다고 표시한다. 안내 미발송 경보와 매니저 화면 위 띠가 바로 사라진다 */
    @Transactional
    fun markGuideSent(reservationId: String): RoomRef {
        val reservation = store.reservation(reservationId) ?: throw NotFoundException("예약 $reservationId")
        val room = store.room(reservation.roomId) ?: throw NotFoundException("객실 ${reservation.roomId}")
        store.markGuideSent(reservation.id, clock.instant())
        return RoomRef(room.branchId, room.id)
    }
}
