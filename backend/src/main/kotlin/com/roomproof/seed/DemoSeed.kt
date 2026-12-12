// 데모 데이터. 한 지점 16객실, 작업자 3명, 오늘 입실과 청소 상태를 now 기준 상대 시각으로 만든다.
// 언제 열어도 규칙 7종이 모두 한 번 이상 걸리도록 짰고, 객실별로 기대하는 예외는 DemoSeedTest가 고정한다.
// 실제 운영의 "정오 안내" 같은 시각 규칙 대신 상대 시각을 쓰는 이유: 시연 시각과 무관하게 같은 장면이 나와야 해서.
package com.roomproof.seed

import com.roomproof.domain.CaptureVia
import com.roomproof.domain.ChecklistItem
import com.roomproof.domain.ChecklistTemplate
import com.roomproof.domain.CleaningTask
import com.roomproof.domain.Evidence
import com.roomproof.domain.RedoReason
import com.roomproof.domain.RedoRequest
import com.roomproof.domain.Reservation
import com.roomproof.domain.Room
import com.roomproof.domain.RoomType
import com.roomproof.domain.ScanRecord
import com.roomproof.domain.ScanSource
import com.roomproof.domain.TaskStatus
import com.roomproof.domain.Worker
import com.roomproof.domain.lockChecklist
import java.time.Instant

const val DEMO_BRANCH_ID = "b-demo"

/** 시드 사진은 프런트엔드 public/seed의 SVG를 가리킨다. 올린 사진은 DB에 담는다 */
data class SeedPhoto(val id: String, val url: String)

data class SeedData(
    val seededAt: Instant,
    val rooms: List<Room>,
    val workers: List<Worker>,
    val templates: List<ChecklistTemplate>,
    val reservations: List<Reservation>,
    val tasks: List<CleaningTask>,
    val photos: List<SeedPhoto>,
)

private const val MINUTE_MS = 60_000L

private val ITEMS = listOf(
    ChecklistItem("bed", "item.bed", "ref-bed"),
    ChecklistItem("bath", "item.bath", "ref-bath"),
    ChecklistItem("towel", "item.towel", "ref-towel"),
    ChecklistItem("floor", "item.floor", "ref-floor"),
)

private val PHOTOS = listOf(
    SeedPhoto("ref-bed", "/seed/bed-ref.svg"),
    SeedPhoto("ref-bath", "/seed/bath-ref.svg"),
    SeedPhoto("ref-towel", "/seed/amenity-ref.svg"),
    SeedPhoto("ref-floor", "/seed/entry-ref.svg"),
    SeedPhoto("shot-bed", "/seed/bed-shot.svg"),
    SeedPhoto("shot-bed-messy", "/seed/bed-shot-messy.svg"),
    SeedPhoto("shot-bath", "/seed/bath-shot.svg"),
    SeedPhoto("shot-bath-missing", "/seed/bath-shot-missing.svg"),
    SeedPhoto("shot-towel", "/seed/amenity-shot.svg"),
    SeedPhoto("shot-floor", "/seed/entry-shot.svg"),
)

private val WORKERS = listOf(
    Worker("w-hana", DEMO_BRANCH_ID, "김하나"),
    Worker("w-linh", DEMO_BRANCH_ID, "Nguyễn Linh"),
    Worker("w-minsu", DEMO_BRANCH_ID, "박민수"),
)

private val ROOM_TYPES = mapOf(
    "201" to RoomType.STUDIO, "202" to RoomType.STUDIO, "203" to RoomType.TWIN, "204" to RoomType.STUDIO,
    "301" to RoomType.TWIN, "302" to RoomType.STUDIO, "303" to RoomType.STUDIO, "304" to RoomType.TWIN,
    "401" to RoomType.SUITE, "402" to RoomType.TWIN, "403" to RoomType.STUDIO, "404" to RoomType.STUDIO,
    "501" to RoomType.SUITE, "502" to RoomType.TWIN, "503" to RoomType.STUDIO, "504" to RoomType.STUDIO,
)

/** 항목, 사진, 촬영 시각(분), 앨범에서 올렸는지 */
private data class Shot(val item: String, val photo: String, val minute: Double, val fromFile: Boolean = false)

private data class TaskPlan(
    val worker: String,
    val status: TaskStatus,
    val start: Int? = null, // 분, 없으면 시작 전
    val end: Int? = null, // 분, 제출 시각
    val shots: List<Shot> = emptyList(),
    val redo: RedoReason? = null,
    val redoItems: List<String> = emptyList(), // 다시 할 항목
)

private data class Previous(val checkOut: Int, val leftAt: Int? = null) // 직전 투숙의 예정·실제 퇴실 (분)

private data class Next(val checkIn: Int, val guideDue: Int = -120, val guideSent: Boolean = true)

/** 객실 하나의 오늘 장면: 직전 투숙, 다음 입실, 청소 작업 */
private data class RoomPlan(
    val previous: Previous? = null,
    val next: Next? = null,
    val staying: Boolean = false, // 투숙 중이라 오늘 청소 없음
    val task: TaskPlan? = null,
)

private val NORMAL = listOf("shot-bed", "shot-bath", "shot-towel", "shot-floor")

private fun spread(start: Int, photos: List<String> = NORMAL): List<Shot> =
    ITEMS.mapIndexed { i, item -> Shot(item.id, photos[i], (start + 6 + i * 6).toDouble()) }

private fun shots(vararg list: Shot) = list.toList()

/** 시나리오. 숫자는 now를 10분 단위로 내린 시각 기준 분(음수는 과거) */
private val PLAN: Map<String, RoomPlan> = linkedMapOf(
    // 정상: 오전에 끝나 승인, 오후 입실
    "201" to RoomPlan(Previous(-300, -320), Next(200), task = TaskPlan("w-hana", TaskStatus.APPROVED, -180, -150, spread(-180))),
    // 오늘 입실도 청소도 없음
    "202" to RoomPlan(),
    // 입실 위험: 50분 뒤 입실인데 아직 사진 1장
    "203" to RoomPlan(Previous(-200, -210), Next(50), task = TaskPlan("w-minsu", TaskStatus.IN_PROGRESS, -25, shots = shots(Shot("bed", "shot-bed", -15.0)))),
    // 시작 전, 입실은 여유
    "204" to RoomPlan(Previous(-180, -120), Next(240), task = TaskPlan("w-minsu", TaskStatus.ASSIGNED)),
    // 진행 중, 입실까지 2시간 가까이
    "301" to RoomPlan(
        Previous(-240, -250), Next(115),
        task = TaskPlan("w-hana", TaskStatus.IN_PROGRESS, -33, shots = shots(Shot("bed", "shot-bed", -24.0), Shot("bath", "shot-bath", -12.0))),
    ),
    // 정상 제출, 검토 대기
    "302" to RoomPlan(Previous(-240, -260), Next(260), task = TaskPlan("w-linh", TaskStatus.SUBMITTED, -45, -14, spread(-45))),
    // 연박 투숙 중
    "303" to RoomPlan(staying = true),
    // 안내 미발송: 청소는 승인됐지만 80분 뒤 입실할 손님에게 출입 안내가 안 감
    "304" to RoomPlan(Previous(-260, -270), Next(80, guideDue = -100, guideSent = false), task = TaskPlan("w-hana", TaskStatus.APPROVED, -200, -160, spread(-200))),
    // 너무 느림: 스위트 기준 60분에 130분
    "401" to RoomPlan(
        Previous(-330, -340), Next(300),
        task = TaskPlan(
            "w-hana", TaskStatus.SUBMITTED, -135, -5,
            shots(Shot("bed", "shot-bed", -120.0), Shot("bath", "shot-bath", -80.0), Shot("towel", "shot-towel", -40.0), Shot("floor", "shot-floor", -10.0)),
        ),
    ),
    // 체크아웃 지연: 예정 퇴실 160분 지났는데 퇴실 기록 없음, 80분 뒤 다음 입실
    "402" to RoomPlan(Previous(-160), Next(80), task = TaskPlan("w-linh", TaskStatus.ASSIGNED)),
    // 사진 확인 필요: 욕실 사진 없음 + 수건 사진은 앨범에서
    "403" to RoomPlan(
        Previous(-200, -210), Next(170),
        task = TaskPlan(
            "w-minsu", TaskStatus.SUBMITTED, -40, -10,
            shots(Shot("bed", "shot-bed", -34.0), Shot("towel", "shot-towel", -22.0, fromFile = true), Shot("floor", "shot-floor", -13.0)),
        ),
    ),
    // 재청소 요청: 침구 주름, 침구만 다시 (나머지 항목은 지난 사진을 그대로 씀)
    "404" to RoomPlan(
        Previous(-230, -240), Next(200),
        task = TaskPlan(
            "w-linh", TaskStatus.REDO, -90, -60,
            shots(Shot("bed", "shot-bed-messy", -84.0), Shot("bath", "shot-bath", -76.0), Shot("towel", "shot-towel", -70.0), Shot("floor", "shot-floor", -63.0)),
            redo = RedoReason.BEDDING_WRINKLE,
            redoItems = listOf("bed"),
        ),
    ),
    // 정상 승인, 오늘 입실 없음
    "501" to RoomPlan(Previous(-300, -310), task = TaskPlan("w-linh", TaskStatus.APPROVED, -280, -230, spread(-280))),
    // 청소를 마치고 사진 4장을 마지막 1분 남짓에 한꺼번에 찍음: 정상이라 판정 없음, 검토 대기
    "502" to RoomPlan(
        Previous(-200, -205), Next(230),
        task = TaskPlan(
            "w-linh", TaskStatus.SUBMITTED, -35, 0,
            shots(Shot("bed", "shot-bed", -1.5), Shot("bath", "shot-bath-missing", -1.0), Shot("towel", "shot-towel", -0.6), Shot("floor", "shot-floor", -0.2)),
        ),
    ),
    // 너무 빠름: 스튜디오 기준 30분에 12분
    "503" to RoomPlan(
        Previous(-150, -160), Next(90),
        task = TaskPlan(
            "w-minsu", TaskStatus.SUBMITTED, -14, -2,
            shots(Shot("bed", "shot-bed", -13.0), Shot("bath", "shot-bath", -10.0), Shot("towel", "shot-towel", -7.0), Shot("floor", "shot-floor", -4.0)),
        ),
    ),
    // 입실 지연: 입실 시각이 20분 지났는데 청소를 시작도 못 함
    "504" to RoomPlan(Previous(-150, -170), Next(-20), task = TaskPlan("w-hana", TaskStatus.ASSIGNED)),
)

/** now를 10분 단위로 내린 시각. 화면에 14:30처럼 보이게 */
private fun baseOf(now: Instant): Long = Math.floorDiv(now.toEpochMilli(), 10 * MINUTE_MS) * 10 * MINUTE_MS

fun buildSeed(now: Instant): SeedData {
    val base = baseOf(now)
    fun at(minute: Double): Instant = Instant.ofEpochMilli(base + (minute * MINUTE_MS).toLong())
    fun at(minute: Int): Instant = at(minute.toDouble())

    val templates = RoomType.entries.map { ChecklistTemplate("tpl-${it.code}", 1, it, ITEMS.toList()) }
    val templateOf = templates.associateBy { it.roomType }
    val rooms = mutableListOf<Room>()
    val reservations = mutableListOf<Reservation>()
    val tasks = mutableListOf<CleaningTask>()

    for ((name, plan) in PLAN) {
        val room = Room("r-$name", DEMO_BRANCH_ID, name, ROOM_TYPES.getValue(name))
        rooms += room
        if (plan.staying) {
            reservations += Reservation("res-$name-stay", room.id, at(-26 * 60), at(20 * 60), guideDueAt = at(-28 * 60), guideSentAt = at(-28 * 60))
        }
        plan.previous?.let { (checkOut, leftAt) ->
            reservations += Reservation(
                id = "res-$name-prev",
                roomId = room.id,
                checkIn = at(checkOut - 24 * 60 + 60),
                checkOut = at(checkOut),
                actualCheckOut = leftAt?.let { at(it) },
                guideDueAt = at(checkOut - 24 * 60 - 120),
                guideSentAt = at(checkOut - 24 * 60 - 120),
            )
        }
        plan.next?.let { next ->
            reservations += Reservation(
                id = "res-$name-next",
                roomId = room.id,
                checkIn = at(next.checkIn),
                checkOut = at(next.checkIn + 20 * 60),
                guideDueAt = at(next.guideDue),
                guideSentAt = if (next.guideSent) at(next.guideDue) else null,
            )
        }
        plan.task?.let { t ->
            val evidence = t.shots.map { Evidence(it.item, it.photo, at(it.minute), if (it.fromFile) CaptureVia.FILE else CaptureVia.LIVE) }
            tasks += CleaningTask(
                id = "t-$name",
                roomId = room.id,
                workerId = t.worker,
                status = t.status,
                scan = t.start?.let { ScanRecord(ScanSource.QR, at(it), t.end?.let { end -> at(end) }) },
                checklist = t.start?.let { lockChecklist(templateOf.getValue(room.type), at(it)) },
                evidence = evidence,
                redoHistory = listOfNotNull(t.redo?.let { RedoRequest(it, null, at((t.end ?: 0) + 10), t.redoItems) }),
                approvedAt = if (t.status == TaskStatus.APPROVED && t.end != null) at(t.end + 20) else null,
            )
        }
    }
    return SeedData(Instant.ofEpochMilli(base), rooms, WORKERS, templates, reservations, tasks, PHOTOS)
}
