// 검토 신호: 증빙 사진 문제, 소요 시간 이상. 제출된 작업(매니저 결정 대기)에만 낸다.
// 개인 순위가 아니라 "이 작업을 한 번 더 볼 이유"로만 쓴다.
package com.roomproof.domain.rules

import com.roomproof.domain.CleaningTask
import com.roomproof.domain.CaptureVia
import com.roomproof.domain.Evidence
import com.roomproof.domain.Finding
import com.roomproof.domain.RuleId
import com.roomproof.domain.Severity
import com.roomproof.domain.checklistItems
import com.roomproof.domain.durationRatio
import com.roomproof.domain.minutesBetween
import com.roomproof.domain.taskDurationMinutes
import kotlin.math.roundToInt

/**
 * 증빙 사진 문제: 항목 누락, 파일 업로드, 몰아찍기. 이번 회차 사진만 본다.
 * 누락은 작업을 시작할 때 고정한 점검표로 판정한다. 고정본이 없는 예전 작업만 현재 템플릿을 쓴다.
 */
object EvidenceGaps : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        val task = ctx.task
        if (task == null || !awaitingReview(task)) return emptyList()
        val items = checklistItems(task, ctx.template) ?: return emptyList()
        val evidence = task.roundEvidence()
        val results = mutableListOf<Finding>()

        val captured = evidence.map { it.itemId }.toSet()
        val missing = items.count { it.id !in captured }
        if (missing > 0) {
            val params = buildMap<String, Any> {
                put("count", missing)
                task.checklist?.let { put("version", it.version) } // 매니저 화면: "점검표 v3 기준"
            }
            results += finding(ctx, task, "finding.evidenceMissing", params)
        }

        val fromFile = evidence.count { it.capturedVia == CaptureVia.FILE }
        if (fromFile > 0) results += finding(ctx, task, "finding.evidenceFile", mapOf("count" to fromFile))

        if (isBurst(evidence, ctx)) results += finding(ctx, task, "finding.evidenceBurst", mapOf("count" to evidence.size))
        return results
    }

    /** 첫 사진부터 마지막 사진까지 걸린 시간이 너무 짧으면 몰아찍기 의심 */
    private fun isBurst(evidence: List<Evidence>, ctx: EvalContext): Boolean {
        if (evidence.size < ctx.config.minEvidenceCountForSpan) return false
        val times = evidence.map { it.capturedAt }
        return minutesBetween(times.min(), times.max()) < ctx.config.minEvidenceSpanMinutes
    }

    private fun finding(ctx: EvalContext, task: CleaningTask, reasonKey: String, params: Map<String, Any>) =
        Finding(RuleId.EVIDENCE_GAPS, Severity.WARN, ctx.room.id, task.id, reasonKey, params)
}

/** 객실 유형 기준 대비 소요 시간이 지나치게 짧거나(too-fast) 긴(too-slow) 작업 */
object DurationOutlier : Rule {
    override fun evaluate(ctx: EvalContext): List<Finding> {
        val task = ctx.task
        if (task == null || !awaitingReview(task)) return emptyList()
        val ratio = durationRatio(task, ctx.room.type, ctx.config) ?: return emptyList()
        val params = mapOf(
            "minutes" to (taskDurationMinutes(task) ?: 0.0).roundToInt(),
            "baseline" to ctx.config.baselineOf(ctx.room.type),
        )
        return when {
            ratio < ctx.config.tooFastRatio ->
                listOf(Finding(RuleId.TOO_FAST, Severity.WARN, ctx.room.id, task.id, "finding.tooFast", params))
            ratio > ctx.config.tooSlowRatio ->
                listOf(Finding(RuleId.TOO_SLOW, Severity.INFO, ctx.room.id, task.id, "finding.tooSlow", params))
            else -> emptyList()
        }
    }
}
