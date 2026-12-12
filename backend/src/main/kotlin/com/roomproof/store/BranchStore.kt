// 저장소: 도메인 객체와 PostgreSQL 행을 SQL로 직접 옮긴다.
// 작업은 버전(낙관적 잠금)과 함께 읽고, 저장할 때 버전이 그대로인지 확인한다.
package com.roomproof.store

import com.roomproof.domain.ChecklistItem
import com.roomproof.domain.ChecklistSnapshot
import com.roomproof.domain.ChecklistTemplate
import com.roomproof.domain.CleaningTask
import com.roomproof.domain.Coded
import com.roomproof.domain.Evidence
import com.roomproof.domain.RedoRequest
import com.roomproof.domain.Reservation
import com.roomproof.domain.Room
import com.roomproof.domain.RoomType
import com.roomproof.domain.ScanRecord
import com.roomproof.domain.ScanSource
import com.roomproof.domain.TaskStatus
import com.roomproof.domain.Worker
import com.roomproof.domain.codeOf
import com.roomproof.seed.SeedData
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.json.JsonMapper
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset

data class StoredTask(val task: CleaningTask, val version: Long)

data class PhotoContent(val contentType: String, val bytes: ByteArray)

/** 다른 요청이 먼저 같은 작업을 바꿨다 */
class ConcurrentUpdateException(taskId: String) : RuntimeException("작업 $taskId 이 그사이 바뀌었습니다")

private const val SEEDED_AT_KEY = "seeded_at"

@Repository
class BranchStore(private val jdbc: JdbcClient, private val json: JsonMapper) {
    private val itemsType = object : TypeReference<List<ChecklistItem>>() {}
    private val idsType = object : TypeReference<List<String>>() {}

    fun rooms(branchId: String): List<Room> =
        jdbc.sql("select * from rooms where branch_id = :b order by name").param("b", branchId).query { rs, _ -> rs.room() }.list()

    fun room(roomId: String): Room? =
        jdbc.sql("select * from rooms where id = :id").param("id", roomId).query { rs, _ -> rs.room() }.optional().orElse(null)

    fun workers(branchId: String): List<Worker> =
        jdbc.sql("select * from workers where branch_id = :b order by id").param("b", branchId)
            .query { rs, _ -> Worker(rs.getString("id"), rs.getString("branch_id"), rs.getString("name")) }.list()

    fun templates(): List<ChecklistTemplate> =
        jdbc.sql("select * from checklist_templates order by id").query { rs, _ ->
            ChecklistTemplate(rs.getString("id"), rs.getInt("version"), rs.code("room_type"), json.readValue(rs.getString("items"), itemsType))
        }.list()

    fun reservations(branchId: String): List<Reservation> =
        jdbc.sql(
            """
            select r.* from reservations r join rooms m on m.id = r.room_id
            where m.branch_id = :b order by r.check_in, r.id
            """,
        ).param("b", branchId).query { rs, _ -> rs.reservation() }.list()

    fun reservationsOfRoom(roomId: String): List<Reservation> =
        jdbc.sql("select * from reservations where room_id = :r order by check_in, id").param("r", roomId).query { rs, _ -> rs.reservation() }.list()

    fun reservation(reservationId: String): Reservation? =
        jdbc.sql("select * from reservations where id = :id").param("id", reservationId).query { rs, _ -> rs.reservation() }.optional().orElse(null)

    /** 출입 안내 발송 시각을 남긴다. 이미 남아 있으면 처음 시각을 지킨다(두 번 눌러도 같음) */
    fun markGuideSent(reservationId: String, at: Instant): Boolean =
        jdbc.sql("update reservations set guide_sent_at = :at where id = :id and guide_sent_at is null")
            .param("at", at.sql()).param("id", reservationId).update() > 0

    fun tasks(branchId: String): List<StoredTask> =
        loadTasks("select t.* from cleaning_tasks t join rooms m on m.id = t.room_id where m.branch_id = :p order by t.id", branchId)

    fun tasksOfRoom(roomId: String): List<StoredTask> = loadTasks("select * from cleaning_tasks where room_id = :p order by id", roomId)

    fun task(taskId: String): StoredTask? = loadTasks("select * from cleaning_tasks where id = :p", taskId).firstOrNull()

    /** 사진 id → 화면에서 쓸 주소. 시드 사진은 정적 파일 주소, 올린 사진은 사진 API */
    fun photoUrls(ids: Collection<String>): Map<String, String> {
        if (ids.isEmpty()) return emptyMap()
        return jdbc.sql("select id, url from photos where id in (:ids)").param("ids", ids.toSet())
            .query { rs, _ -> rs.getString("id") to (rs.getString("url") ?: "/api/photos/${rs.getString("id")}") }
            .list().toMap()
    }

    fun photoContent(photoId: String): PhotoContent? =
        jdbc.sql("select content_type, content from photos where id = :id and content is not null").param("id", photoId)
            .query { rs, _ -> PhotoContent(rs.getString("content_type"), rs.getBytes("content")) }.optional().orElse(null)

    fun insertPhoto(id: String, contentType: String, bytes: ByteArray) {
        jdbc.sql("insert into photos (id, content_type, content) values (:id, :type, :content)")
            .param("id", id).param("type", contentType).param("content", bytes).update()
    }

    /**
     * 작업을 저장한다. 읽은 뒤 다른 요청이 먼저 바꿨으면 ConcurrentUpdateException.
     * 증빙과 재청소 요청 이력은 추가만 하므로 before에 없던 뒷부분만 넣는다.
     */
    fun saveTask(before: StoredTask, after: CleaningTask): StoredTask {
        val kept = before.task.evidence.size
        check(after.evidence.take(kept) == before.task.evidence) { "증빙은 추가만 할 수 있습니다" }
        val keptRedo = before.task.redoHistory.size
        check(after.redoHistory.take(keptRedo) == before.task.redoHistory) { "재청소 요청 이력은 추가만 할 수 있습니다" }
        val updated = jdbc.sql(
            """
            update cleaning_tasks set
              status = :status, scan_source = :scanSource, started_at = :startedAt, ended_at = :endedAt,
              checklist_template_id = :tplId, checklist_version = :tplVersion, checklist_locked_at = :lockedAt,
              checklist_items = cast(:items as jsonb),
              approved_at = :approvedAt, version = version + 1
            where id = :id and version = :version
            """,
        ).params(taskParams(after)).param("version", before.version).update()
        if (updated == 0) throw ConcurrentUpdateException(after.id)
        insertEvidence(after.id, after.evidence.drop(kept))
        insertRedo(after.id, after.redoHistory.drop(keptRedo))
        return StoredTask(after, before.version + 1)
    }

    /** 데모 초기화: 모든 행을 지우고 시드를 넣는다 */
    fun replaceAll(seed: SeedData) {
        jdbc.sql("truncate redo_requests, evidence, cleaning_tasks, reservations, checklist_templates, photos, workers, rooms, demo_meta").update()
        seed.rooms.forEach {
            jdbc.sql("insert into rooms (id, branch_id, name, type) values (:id, :b, :name, :type)")
                .param("id", it.id).param("b", it.branchId).param("name", it.name).param("type", it.type.code).update()
        }
        seed.workers.forEach {
            jdbc.sql("insert into workers (id, branch_id, name) values (:id, :b, :name)")
                .param("id", it.id).param("b", it.branchId).param("name", it.name).update()
        }
        seed.photos.forEach { jdbc.sql("insert into photos (id, url) values (:id, :url)").param("id", it.id).param("url", it.url).update() }
        seed.templates.forEach {
            jdbc.sql("insert into checklist_templates (id, version, room_type, items) values (:id, :v, :type, cast(:items as jsonb))")
                .param("id", it.id).param("v", it.version).param("type", it.roomType.code).param("items", json.writeValueAsString(it.items)).update()
        }
        seed.reservations.forEach {
            jdbc.sql(
                """
                insert into reservations (id, room_id, check_in, check_out, actual_check_out, guide_due_at, guide_sent_at)
                values (:id, :room, :in, :out, :left, :due, :sent)
                """,
            ).param("id", it.id).param("room", it.roomId).param("in", it.checkIn.sql()).param("out", it.checkOut.sql())
                .param("left", it.actualCheckOut.sql()).param("due", it.guideDueAt.sql()).param("sent", it.guideSentAt.sql()).update()
        }
        seed.tasks.forEach {
            jdbc.sql(
                """
                insert into cleaning_tasks (id, room_id, worker_id, status, scan_source, started_at, ended_at,
                  checklist_template_id, checklist_version, checklist_locked_at, checklist_items, approved_at)
                values (:id, :roomId, :workerId, :status, :scanSource, :startedAt, :endedAt,
                  :tplId, :tplVersion, :lockedAt, cast(:items as jsonb), :approvedAt)
                """,
            ).params(taskParams(it)).param("roomId", it.roomId).param("workerId", it.workerId).update()
            insertEvidence(it.id, it.evidence)
            insertRedo(it.id, it.redoHistory)
        }
        jdbc.sql("insert into demo_meta (key, value) values (:k, :v)").param("k", SEEDED_AT_KEY).param("v", seed.seededAt.toString()).update()
    }

    fun seededAt(): Instant? =
        jdbc.sql("select value from demo_meta where key = :k").param("k", SEEDED_AT_KEY).query(String::class.java).optional()
            .map(Instant::parse).orElse(null)

    private fun loadTasks(sql: String, param: String): List<StoredTask> {
        val rows = jdbc.sql(sql).param("p", param).query { rs, _ -> rs.taskRow() }.list()
        if (rows.isEmpty()) return emptyList()
        val evidence = jdbc.sql("select * from evidence where task_id in (:ids) order by seq").param("ids", rows.map { it.task.id })
            .query { rs, _ ->
                rs.getString("task_id") to Evidence(rs.getString("item_id"), rs.getString("photo_id"), rs.instant("captured_at")!!, rs.code("captured_via"))
            }.list().groupBy({ it.first }, { it.second })
        val redo = jdbc.sql("select * from redo_requests where task_id in (:ids) order by seq").param("ids", rows.map { it.task.id })
            .query { rs, _ ->
                rs.getString("task_id") to RedoRequest(
                    rs.code("reason"), rs.getString("note"), rs.instant("requested_at")!!, json.readValue(rs.getString("item_ids"), idsType),
                )
            }.list().groupBy({ it.first }, { it.second })
        return rows.map { it.copy(task = it.task.copy(evidence = evidence[it.task.id].orEmpty(), redoHistory = redo[it.task.id].orEmpty())) }
    }

    private fun insertRedo(taskId: String, list: List<RedoRequest>) = list.forEach {
        jdbc.sql("insert into redo_requests (task_id, reason, note, item_ids, requested_at) values (:t, :reason, :note, cast(:items as jsonb), :at)")
            .param("t", taskId).param("reason", it.reason.code).param("note", it.note).param("items", json.writeValueAsString(it.itemIds))
            .param("at", it.requestedAt.sql()).update()
    }

    private fun insertEvidence(taskId: String, list: List<Evidence>) = list.forEach {
        jdbc.sql("insert into evidence (task_id, item_id, photo_id, captured_at, captured_via) values (:t, :item, :photo, :at, :via)")
            .param("t", taskId).param("item", it.itemId).param("photo", it.photoId).param("at", it.capturedAt.sql()).param("via", it.capturedVia.code)
            .update()
    }

    private fun taskParams(t: CleaningTask): Map<String, Any?> = mapOf(
        "id" to t.id,
        "status" to t.status.code,
        "scanSource" to t.scan?.source?.code,
        "startedAt" to t.scan?.startedAt.sql(),
        "endedAt" to t.scan?.endedAt.sql(),
        "tplId" to t.checklist?.templateId,
        "tplVersion" to t.checklist?.version,
        "lockedAt" to t.checklist?.lockedAt.sql(),
        "items" to t.checklist?.items?.let(json::writeValueAsString),
        "approvedAt" to t.approvedAt.sql(),
    )

    private fun ResultSet.room() = Room(getString("id"), getString("branch_id"), getString("name"), code<RoomType>("type"))

    private fun ResultSet.reservation() = Reservation(
        id = getString("id"),
        roomId = getString("room_id"),
        checkIn = instant("check_in")!!,
        checkOut = instant("check_out")!!,
        actualCheckOut = instant("actual_check_out"),
        guideDueAt = instant("guide_due_at")!!,
        guideSentAt = instant("guide_sent_at"),
    )

    private fun ResultSet.taskRow(): StoredTask {
        val startedAt = instant("started_at")
        val lockedAt = instant("checklist_locked_at")
        val task = CleaningTask(
            id = getString("id"),
            roomId = getString("room_id"),
            workerId = getString("worker_id"),
            status = code<TaskStatus>("status"),
            scan = startedAt?.let { ScanRecord(code<ScanSource>("scan_source"), it, instant("ended_at")) },
            checklist = lockedAt?.let {
                ChecklistSnapshot(getString("checklist_template_id"), getInt("checklist_version"), json.readValue(getString("checklist_items"), itemsType), it)
            },
            approvedAt = instant("approved_at"),
        )
        return StoredTask(task, getLong("version"))
    }
}

private fun Instant?.sql(): OffsetDateTime? = this?.atOffset(ZoneOffset.UTC)

private fun ResultSet.instant(column: String): Instant? = getObject(column, OffsetDateTime::class.java)?.toInstant()

private inline fun <reified E> ResultSet.code(column: String): E where E : Enum<E>, E : Coded =
    codeOf<E>(getString(column)) ?: error("알 수 없는 코드 $column=${getString(column)}")
