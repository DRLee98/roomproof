// REST API. 쓰기 요청은 저장(커밋)한 뒤 바뀐 객실 상태를 웹소켓으로 알리고, 같은 이벤트를 응답으로 돌려준다.
// 버튼을 누른 사람은 응답으로 바로 화면을 바꾸고, 같은 이벤트가 웹소켓으로 다시 오면 seq로 걸러 낸다.
package com.roomproof.api

import com.roomproof.app.DemoData
import com.roomproof.app.ReservationCommands
import com.roomproof.app.TaskCommands
import com.roomproof.domain.CaptureVia
import com.roomproof.domain.RedoReason
import com.roomproof.domain.ScanSource
import com.roomproof.domain.codeOf
import com.roomproof.realtime.BoardPublisher
import com.roomproof.seed.DEMO_BRANCH_ID
import com.roomproof.store.BranchStore
import org.springframework.http.CacheControl
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.multipart.MultipartFile
import java.time.Duration

/** 요청 값이 형식에 맞지 않는다 (400) */
class BadRequestException(message: String) : RuntimeException(message)

data class ScanBody(val workerId: String, val source: String = "qr")

data class WorkerBody(val workerId: String)

data class RedoBody(val reason: String, val note: String? = null, val itemIds: List<String> = emptyList())

/** 올릴 수 있는 사진 형식. SVG는 스크립트를 담을 수 있어 받지 않는다 */
private val PHOTO_TYPES = setOf("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif")

@RestController
@RequestMapping("/api")
class BoardController(private val publisher: BoardPublisher) {
    @GetMapping("/branches/{branchId}/board")
    fun board(@PathVariable branchId: String): BoardDto = publisher.snapshot(branchId)
}

@RestController
@RequestMapping("/api")
class CleanerController(private val commands: TaskCommands, private val publisher: BoardPublisher) {
    /** 문 앞 QR·NFC를 찍었다: 그 객실의 현재 작업을 시작한다 */
    @PostMapping("/rooms/{roomId}/scan")
    fun scan(@PathVariable roomId: String, @RequestBody body: ScanBody): BoardEventDto {
        val source = codeOf<ScanSource>(body.source) ?: throw BadRequestException("source는 qr 또는 nfc")
        return publisher.publishRoom(commands.scan(roomId, body.workerId, source))
    }

    @PostMapping("/tasks/{taskId}/evidence", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    fun evidence(
        @PathVariable taskId: String,
        @RequestParam workerId: String,
        @RequestParam itemId: String,
        @RequestParam capturedVia: String,
        @RequestParam photo: MultipartFile,
    ): BoardEventDto {
        val via = codeOf<CaptureVia>(capturedVia) ?: throw BadRequestException("capturedVia는 live 또는 file")
        val type = photo.contentType?.lowercase()
        if (type !in PHOTO_TYPES) throw BadRequestException("사진 형식이 아닙니다: $type")
        if (photo.isEmpty) throw BadRequestException("빈 파일입니다")
        return publisher.publishRoom(commands.addPhoto(taskId, workerId, itemId, via, type!!, photo.bytes))
    }

    @PostMapping("/tasks/{taskId}/submit")
    fun submit(@PathVariable taskId: String, @RequestBody body: WorkerBody): BoardEventDto =
        publisher.publishRoom(commands.submit(taskId, body.workerId))
}

@RestController
@RequestMapping("/api")
class ManagerController(
    private val commands: TaskCommands,
    private val reservations: ReservationCommands,
    private val publisher: BoardPublisher,
) {
    @PostMapping("/tasks/{taskId}/approve")
    fun approve(@PathVariable taskId: String): BoardEventDto = publisher.publishRoom(commands.approve(taskId))

    @PostMapping("/tasks/{taskId}/redo")
    fun redo(@PathVariable taskId: String, @RequestBody body: RedoBody): BoardEventDto {
        val reason = codeOf<RedoReason>(body.reason) ?: throw BadRequestException("알 수 없는 재청소 사유: ${body.reason}")
        return publisher.publishRoom(commands.redo(taskId, reason, body.note, body.itemIds))
    }

    /** 출입 안내를 앱 밖(문자·메신저)으로 보냈다고 남긴다 */
    @PostMapping("/reservations/{reservationId}/guide-sent")
    fun guideSent(@PathVariable reservationId: String): BoardEventDto = publisher.publishRoom(reservations.markGuideSent(reservationId))
}

@RestController
@RequestMapping("/api")
class PhotoController(private val store: BranchStore) {
    /** 올린 사진. id가 바뀌지 않으므로 오래 캐시한다 */
    @GetMapping("/photos/{photoId}")
    fun photo(@PathVariable photoId: String): ResponseEntity<ByteArray> {
        val photo = store.photoContent(photoId) ?: return ResponseEntity.notFound().build()
        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(photo.contentType))
            .cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
            .header("X-Content-Type-Options", "nosniff")
            .body(photo.bytes)
    }
}

@RestController
@RequestMapping("/api/demo")
class DemoController(private val demo: DemoData, private val publisher: BoardPublisher) {
    /** 지금 시각 기준으로 데모 장면을 다시 만들고, 접속한 화면 모두에 전체 상태를 다시 받으라고 알린다 */
    @PostMapping("/reset")
    fun reset(): BoardEventDto {
        demo.reset()
        return publisher.publishReset(DEMO_BRANCH_ID)
    }
}
