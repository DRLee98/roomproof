// 규칙: 제출된 작업의 증빙 사진 문제 — 항목 누락, 파일 업로드, 몰아찍기.

import { minutesBetween } from '../../lib/time.ts'
import type { ChecklistTemplate, CleaningTask, Evidence, Finding } from '../types.ts'
import { isSubmitted, type EvalContext, type Rule } from './context.ts'

function missingItemIds(template: ChecklistTemplate, evidence: Evidence[]): string[] {
  const captured = new Set(evidence.map((e) => e.itemId))
  return template.items.filter((i) => !captured.has(i.id)).map((i) => i.id)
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
  const { task, template } = ctx
  if (!task || !template || !isSubmitted(task)) return []

  const results: Finding[] = []
  const missing = missingItemIds(template, task.evidence)
  if (missing.length > 0) {
    results.push(finding(ctx, task, 'finding.evidenceMissing', { count: missing.length }))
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
