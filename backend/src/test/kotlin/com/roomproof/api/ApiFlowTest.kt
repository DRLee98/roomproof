// 통합 테스트: 실제 PostgreSQL(Testcontainers)과 HTTP, STOMP 웹소켓으로 청소자·매니저 흐름을 확인한다.
package com.roomproof.api

import com.roomproof.app.DemoData
import com.roomproof.realtime.BoardPublisher
import com.roomproof.seed.DEMO_BRANCH_ID
import com.roomproof.store.BranchStore
import com.roomproof.store.ConcurrentUpdateException
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.testcontainers.service.connection.ServiceConnection
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.core.io.ByteArrayResource
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.messaging.simp.stomp.StompFrameHandler
import org.springframework.messaging.simp.stomp.StompHeaders
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter
import org.springframework.messaging.converter.StringMessageConverter
import org.springframework.util.LinkedMultiValueMap
import org.springframework.util.MimeTypeUtils
import org.springframework.web.client.RestClient
import org.springframework.web.socket.client.standard.StandardWebSocketClient
import org.springframework.web.socket.messaging.WebSocketStompClient
import org.testcontainers.postgresql.PostgreSQLContainer
import org.testcontainers.utility.DockerImageName
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import jakarta.websocket.ContainerProvider
import java.lang.reflect.Type
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 테스트에서 시간을 앞으로 돌릴 수 있는 시계 */
class TestClock(var now: Instant) : Clock() {
    override fun instant(): Instant = now

    override fun getZone(): ZoneId = ZoneOffset.UTC

    override fun withZone(zone: ZoneId?): Clock = this
}

@TestConfiguration(proxyBeanMethods = false)
class TestInfra {
    @Bean
    @ServiceConnection
    fun postgres() = PostgreSQLContainer(DockerImageName.parse("postgres:17-alpine"))

    @Bean
    @Primary
    fun testClock() = TestClock(Instant.parse("2026-12-12T04:43:00Z"))
}

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["roomproof.findings-refresh-ms=3600000"])
@Import(TestInfra::class)
class ApiFlowTest {
    @Value("\${local.server.port}")
    private var port = 0

    @Autowired private lateinit var json: JsonMapper

    @Autowired private lateinit var clock: TestClock

    @Autowired private lateinit var demo: DemoData

    @Autowired private lateinit var store: BranchStore

    @Autowired private lateinit var publisher: BoardPublisher

    private val http by lazy { RestClient.create("http://localhost:$port") }

    private data class Reply(val status: Int, val body: JsonNode)

    @BeforeEach
    fun reset() {
        clock.now = Instant.parse("2026-12-12T04:43:00Z")
        demo.reset()
        publisher.publishReset(DEMO_BRANCH_ID)
    }

    private fun get(path: String): Reply = http.get().uri(path).exchange { _, res -> Reply(res.statusCode.value(), json.readTree(res.body)) }

    private fun post(path: String, body: Any = emptyMap<String, Any>()): Reply =
        http.post().uri(path).contentType(MediaType.APPLICATION_JSON).body(json.writeValueAsString(body))
            .exchange { _, res -> Reply(res.statusCode.value(), json.readTree(res.body)) }

    private fun upload(taskId: String, workerId: String, itemId: String, type: String, bytes: ByteArray, via: String = "live"): Reply {
        val form = LinkedMultiValueMap<String, Any>().apply {
            add("workerId", workerId)
            add("itemId", itemId)
            add("capturedVia", via)
            add("photo", org.springframework.http.HttpEntity(object : ByteArrayResource(bytes) {
                override fun getFilename() = "photo"
            }, org.springframework.http.HttpHeaders().apply { contentType = MediaType.parseMediaType(type) }))
        }
        return http.post().uri("/api/tasks/$taskId/evidence").contentType(MediaType.MULTIPART_FORM_DATA).body(form)
            .exchange { _, res -> Reply(res.statusCode.value(), json.readTree(res.body)) }
    }

    private fun board() = get("/api/branches/$DEMO_BRANCH_ID/board").body

    private fun JsonNode.roomNamed(name: String): JsonNode = this["rooms"].first { it["room"]["name"].asString() == name }

    private fun JsonNode.reasonKeys(): List<String> = (this["findings"] as Iterable<JsonNode>).map { it["reasonKey"].asString() }

    @Test
    fun `전체 상태 - 16객실, 판정, 문자열 코드, 빈 값은 보내지 않음`() {
        val b = board()
        assertEquals(16, b["rooms"].size())
        assertTrue(b["seq"].asLong() > 0)
        assertEquals(listOf("finding.tooFast"), b.roomNamed("503").reasonKeys())
        assertEquals(listOf("finding.arrivalRisk"), b.roomNamed("203").reasonKeys())
        assertEquals("in_progress", b.roomNamed("203")["task"]["status"].asString())
        assertEquals(30, b["baselineMinutes"]["studio"].asInt())
        assertFalse(b.roomNamed("203")["task"].has("approvedAt"), "없는 값은 null 대신 빠진다")
        assertEquals("/seed/bed-shot.svg", b.roomNamed("503")["task"]["evidence"][0]["photoUrl"].asString())
        assertTrue(Instant.parse(b["serverTime"].asString()) == clock.now, "시각은 ISO 문자열")
    }

    @Test
    fun `승인 - 신호가 사라지고, 같은 이벤트가 응답과 웹소켓으로 온다`() {
        val events = subscribe()
        val before = board()
        val taskId = before.roomNamed("503")["task"]["id"].asString()

        val reply = post("/api/tasks/$taskId/approve")
        assertEquals(200, reply.status)
        assertEquals("room", reply.body["type"].asString())
        assertTrue(reply.body["seq"].asLong() > before["seq"].asLong())
        assertEquals("approved", reply.body["room"]["task"]["status"].asString())
        assertEquals(0, reply.body["room"]["findings"].size())

        val pushed = events.poll(5, TimeUnit.SECONDS) ?: fail("웹소켓 이벤트가 오지 않음")
        assertEquals(reply.body, json.readTree(pushed))

        val again = post("/api/tasks/$taskId/approve")
        assertEquals(409, again.status)
        assertEquals("not-submitted", again.body["code"].asString())
    }

    @Test
    fun `재청소 - 기타는 메모가 필요하고, 모르는 사유는 400`() {
        val taskId = board().roomNamed("302")["task"]["id"].asString()
        assertEquals("note-required", post("/api/tasks/$taskId/redo", mapOf("reason" to "other", "itemIds" to listOf("bed"))).body["code"].asString())
        assertEquals(400, post("/api/tasks/$taskId/redo", mapOf("reason" to "smells", "itemIds" to listOf("bed"))).status)
        assertEquals("items-required", post("/api/tasks/$taskId/redo", mapOf("reason" to "dust")).body["code"].asString())
        val ok = post("/api/tasks/$taskId/redo", mapOf("reason" to "other", "note" to " 커튼 얼룩 ", "itemIds" to listOf("bath")))
        assertEquals("redo", ok.body["room"]["task"]["status"].asString())
        assertEquals("커튼 얼룩", ok.body["room"]["task"]["redo"]["note"].asString())
        assertEquals("bath", ok.body["room"]["task"]["redo"]["itemIds"][0].asString())
        // 저장소에서 다시 읽어도 요청 이력과 항목이 남는다
        assertEquals(listOf("bath"), store.task(taskId)!!.task.redoHistory.single().itemIds)
    }

    @Test
    fun `입실 지연 객실 - 제출해도 기준 예약과 입실 지연이 승인 때까지 남는다`() {
        val room = board().roomNamed("504") // 김하나 배정, 입실 20분 지남
        assertEquals("res-504-next", room["arrivalId"].asString())
        assertEquals(listOf("finding.arrivalOverdue"), room.reasonKeys())
        val roomId = room["room"]["id"].asString()
        val taskId = room["task"]["id"].asString()

        post("/api/rooms/$roomId/scan", mapOf("workerId" to "w-hana", "source" to "qr"))
        val submitted = post("/api/tasks/$taskId/submit", mapOf("workerId" to "w-hana")).body["room"]
        assertEquals("res-504-next", submitted["arrivalId"].asString(), "제출해도 지난 입실을 놓지 않는다")
        assertEquals("finding.arrivalOverdueReview", submitted.reasonKeys().first(), "입실 지연이 검토 전 단계로 맨 앞에 남는다")

        val approved = post("/api/tasks/$taskId/approve").body["room"]
        assertFalse(approved.has("arrivalId"), "승인하면 다음 입실(없음)로 넘어간다")
        assertFalse("finding.arrivalOverdueReview" in approved.reasonKeys())
    }

    @Test
    fun `청소자 흐름 - QR 시작, 사진, 제출하면 매니저 판정이 생긴다`() {
        val room = board().roomNamed("204") // 박민수 배정, 시작 전
        val roomId = room["room"]["id"].asString()
        val taskId = room["task"]["id"].asString()

        assertEquals("not-assigned", post("/api/rooms/$roomId/scan", mapOf("workerId" to "w-hana")).body["code"].asString())
        val started = post("/api/rooms/$roomId/scan", mapOf("workerId" to "w-minsu", "source" to "qr"))
        assertEquals("in_progress", started.body["room"]["task"]["status"].asString())
        assertEquals(4, started.body["room"]["task"]["checklist"]["items"].size())

        clock.now = clock.now.plusSeconds(5 * 60)
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 1, 2, 3)
        val shot = upload(taskId, "w-minsu", "bed", "image/png", png)
        assertEquals(200, shot.status)
        val ev = shot.body["room"]["task"]["evidence"][0]
        assertEquals("bed", ev["itemId"].asString())
        assertTrue(ev["current"].asBoolean())
        val photoUrl = ev["photoUrl"].asString()
        assertTrue(photoUrl.startsWith("/api/photos/ph-"), photoUrl)

        val photo = http.get().uri(photoUrl).exchange { _, res -> res.statusCode to res.body.readAllBytes() }
        assertEquals(HttpStatusCode.valueOf(200), photo.first)
        assertTrue(png.contentEquals(photo.second))

        assertEquals(400, upload(taskId, "w-minsu", "bath", "image/svg+xml", "<svg/>".toByteArray()).status, "SVG는 받지 않는다")
        assertEquals("unknown-item", upload(taskId, "w-minsu", "fridge", "image/png", png).body["code"].asString())

        val submitted = post("/api/tasks/$taskId/submit", mapOf("workerId" to "w-minsu"))
        assertEquals("submitted", submitted.body["room"]["task"]["status"].asString())
        // 5분 만에 사진 1장으로 제출: 사진 누락(3장) + 너무 빠름
        assertEquals(listOf("finding.evidenceMissing", "finding.tooFast"), submitted.body["room"].reasonKeys())
        assertEquals("not-in-progress", post("/api/tasks/$taskId/submit", mapOf("workerId" to "w-minsu")).body["code"].asString())
    }

    @Test
    fun `재청소 뒤 다시 찍으면 새 회차 - 지난 사진은 current=false`() {
        val room = board().roomNamed("404") // 재청소 요청 상태
        val roomId = room["room"]["id"].asString()
        val again = post("/api/rooms/$roomId/scan", mapOf("workerId" to "w-linh"))
        val task = again.body["room"]["task"]
        assertEquals("in_progress", task["status"].asString())
        assertEquals(4, task["evidence"].size())
        assertTrue(task["evidence"].none { it["current"].asBoolean() })
        assertEquals("bedding_wrinkle", task["redo"]["reason"].asString(), "재청소 요청 기록은 남는다")
        assertEquals(listOf("bed"), (task["redo"]["itemIds"] as Iterable<JsonNode>).map { it.asString() }, "침구만 다시")
        assertEquals(1, task["redoHistory"].size())
    }

    @Test
    fun `동시에 같은 작업을 바꾸면 늦은 쪽은 저장되지 않는다`() {
        val stored = store.task("t-302")!!
        store.saveTask(stored, stored.task.copy(approvedAt = clock.now))
        try {
            store.saveTask(stored, stored.task.copy(approvedAt = clock.now.plusSeconds(1)))
            fail("버전 충돌이 나야 한다")
        } catch (_: ConcurrentUpdateException) {
        }
        assertEquals(clock.now, store.task("t-302")!!.task.approvedAt)
    }

    @Test
    fun `시간이 흐르면 바뀐 객실만 알린다`() {
        assertEquals(16, publisher.refreshFindings(DEMO_BRANCH_ID), "초기화 직후에는 모두 처음 알림")
        assertEquals(0, publisher.refreshFindings(DEMO_BRANCH_ID), "그대로면 보내지 않는다")
        clock.now = clock.now.plusSeconds(60 * 60)
        val events = subscribe()
        val sent = publisher.refreshFindings(DEMO_BRANCH_ID)
        assertTrue(sent in 1..15, "$sent")
        val names = generateSequence { events.poll(2, TimeUnit.SECONDS) }.take(sent).map { json.readTree(it)["room"]["room"]["name"].asString() }.toList()
        assertTrue("204" in names || "402" in names, "입실이 가까워진 객실이 알림에 있어야 한다: $names")
    }

    @Test
    fun `시간이 흘러 기준 예약만 바뀐 객실도 알린다`() {
        val before = board().roomNamed("201") // 승인됨, 안내 보냄, 200분 뒤 입실
        assertEquals("res-201-next", before["arrivalId"].asString())
        assertTrue(before["findings"].isEmpty, "판정은 없다")
        publisher.refreshFindings(DEMO_BRANCH_ID)
        clock.now = clock.now.plusSeconds(201 * 60) // 입실 준비가 끝난 손님이 들어감
        val events = subscribe()
        val sent = publisher.refreshFindings(DEMO_BRANCH_ID)
        val rooms = generateSequence { events.poll(2, TimeUnit.SECONDS) }.take(sent).map { json.readTree(it)["room"] }.toList()
        val after = rooms.firstOrNull { it["room"]["name"].asString() == "201" } ?: fail("판정은 그대로여도 기준 예약이 바뀌면 보내야 한다")
        assertTrue(after["findings"].isEmpty, "판정은 그대로")
        assertFalse(after.has("arrivalId"), "지난 입실을 붙잡지 않고 다음 입실(없음)로 넘어간다")
    }

    @Test
    fun `웹소켓 전체 상태 - 토픽을 먼저 구독하면 그 뒤 변경은 모두 이벤트로 온다`() {
        val (session, events) = connect()
        val snapshots = LinkedBlockingQueue<String>()
        session.subscribe("/app/branches/$DEMO_BRANCH_ID/board", textHandler(snapshots))
        val snap = json.readTree(snapshots.poll(5, TimeUnit.SECONDS) ?: fail("전체 상태가 오지 않음"))
        assertEquals(16, snap["rooms"].size())
        assertEquals(0.5, snap["durationRatios"]["tooFast"].asDouble())

        val reply = post("/api/tasks/${snap.roomNamed("503")["task"]["id"].asString()}/approve")
        val pushed = json.readTree(events.poll(5, TimeUnit.SECONDS) ?: fail("이벤트가 오지 않음"))
        assertEquals(reply.body, pushed)
        assertTrue(pushed["seq"].asLong() > snap["seq"].asLong())
    }

    @Test
    fun `데모 초기화는 reset 이벤트를 보낸다`() {
        val events = subscribe()
        val reply = post("/api/demo/reset")
        assertEquals("reset", reply.body["type"].asString())
        assertEquals(reply.body, json.readTree(events.poll(5, TimeUnit.SECONDS) ?: fail("reset 이벤트가 오지 않음")))
    }

    @Test
    fun `안내 보냄 표시 - 경보가 사라지고, 두 번 눌러도 처음 시각을 지킨다`() {
        val room = board().roomNamed("304") // 안내 발송 예정 100분 지남, 미발송
        assertEquals(listOf("finding.guideNotSent"), room.reasonKeys())
        val arrivalId = room["arrivalId"].asString()

        val reply = post("/api/reservations/$arrivalId/guide-sent")
        assertEquals(200, reply.status)
        assertEquals(0, reply.body["room"]["findings"].size())
        val sentAt = reply.body["room"]["reservations"].first { it["id"].asString() == arrivalId }["guideSentAt"].asString()
        assertEquals(clock.now, Instant.parse(sentAt))

        clock.now = clock.now.plusSeconds(60)
        val again = post("/api/reservations/$arrivalId/guide-sent").body["room"]
        assertEquals(sentAt, again["reservations"].first { it["id"].asString() == arrivalId }["guideSentAt"].asString())
        assertEquals(404, post("/api/reservations/res-none/guide-sent").status)
    }

    @Test
    fun `없는 작업은 404`() {
        assertEquals(404, post("/api/tasks/t-none/approve").status)
        assertEquals("not-found", post("/api/tasks/t-none/approve").body["code"].asString())
    }

    private fun subscribe(): LinkedBlockingQueue<String> = connect().second

    private fun textHandler(queue: LinkedBlockingQueue<String>) = object : StompFrameHandler {
        override fun getPayloadType(headers: StompHeaders): Type = String::class.java

        override fun handleFrame(headers: StompHeaders, payload: Any?) {
            queue.offer(payload as String)
        }
    }

    /** 연결하고 지점 이벤트 토픽을 구독한다 */
    private fun connect(): Pair<org.springframework.messaging.simp.stomp.StompSession, LinkedBlockingQueue<String>> {
        // 서버는 application/json으로 보낸다. 본문을 그대로 문자열로 받아 JSON으로 비교한다
        val jsonAsText = object : StringMessageConverter() {
            init {
                addSupportedMimeTypes(MimeTypeUtils.APPLICATION_JSON)
            }
        }
        // JSR-356 클라이언트는 기본 8KB 넘는 메시지를 끊는다. 전체 상태(약 23KB)를 받도록 늘린다
        val container = ContainerProvider.getWebSocketContainer().apply { defaultMaxTextMessageBufferSize = 512 * 1024 }
        val client = WebSocketStompClient(StandardWebSocketClient(container)).apply { messageConverter = jsonAsText }
        val session = client.connectAsync("ws://localhost:$port/ws", object : StompSessionHandlerAdapter() {}).get(5, TimeUnit.SECONDS)
        val queue = LinkedBlockingQueue<String>()
        session.subscribe("/topic/branches/$DEMO_BRANCH_ID", textHandler(queue))
        Thread.sleep(Duration.ofMillis(300)) // 구독이 브로커에 등록될 시간
        assertNotNull(session)
        return session to queue
    }
}
