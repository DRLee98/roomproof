// 규칙: 검토 대기(제출) 작업의 증빙 사진 문제 — 항목 누락, 파일 업로드, 몰아찍기. 승인·재청소 뒤에는 내지 않는다.
// 누락은 작업을 시작할 때 고정한 점검표로 판정한다. 고정본이 없는 예전 작업만 현재 템플릿을 쓴다.

import { minutesBetween } from '../../lib/time.ts'
import { checklistItems } from '../checklist.ts'
import type { ChecklistItem, CleaningTask, Evidence, Finding } from '../types.ts'
import { awaitingReview, type EvalContext, type Rule } from './context.ts'

function missingItemIds(items: ChecklistItem[], evidence: Evidence[]): string[] {
  const captured = new Set(evidence.map((e) => e.itemId))
  return items.filter((i) => !captured.has(i.id)).map((i) => i.id)
}

/** 첫 사진부터 마지막 사진까지 걸린 분 */
function captureSpanMinutes(evidence: Evidence[]): number {
  const times = evidence.map((e) => e.capturedAt).sort()
  return minutesBetween(times[0], times[times.length - 1])
}

function isBurst(evidence: Evidence[], ctx: EvalContext): boolean {
  if (evidence.length < ctx.config.minEvidenceCountForSpan) return false
  return captureSpanMinutes(evidence) < ctx.config.minEvidenceSpanMinutes
}

function finding(ctx: EvalContext, task: CleaningTask, reasonKey: string, params: Finding['params']): Finding {
  return { ruleId: 'evidence-gaps', severity: 'warn', roomId: ctx.room.id, taskId: task.id, reasonKey, params }
}

export const evidenceGaps: Rule = (ctx) => {
  const { task } = ctx
  if (!awaitingReview(task)) return []
  const items = checklistItems(task, ctx.template)
  if (!items) return []

  const results: Finding[] = []
  const missing = missingItemIds(items, task.evidence)
  if (missing.length > 0) {
    const params: Finding['params'] = { count: missing.length }
    if (task.checklist) params.version = task.checklist.version // 매니저 화면: "점검표 v3 기준"
    results.push(finding(ctx, task, 'finding.evidenceMissing', params))
  }
  const fromFile = task.evidence.filter((e) => e.capturedVia === 'file').length
  if (fromFile > 0) {
    results.push(finding(ctx, task, 'finding.evidenceFile', { count: fromFile }))
  }
  if (isBurst(task.evidence, ctx)) {
    results.push(finding(ctx, task, 'finding.evidenceBurst', { count: task.evidence.length }))
  }
  return results
}
