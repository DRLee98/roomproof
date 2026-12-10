// 규칙 묶음 실행. 새 규칙은 파일을 추가하고 rules 배열에 넣으면 된다.

import type { Finding, Severity } from '../types.ts'
import { arrivalRisk } from './arrivalRisk.ts'
import type { EvalContext, Rule } from './context.ts'
import { durationOutlier } from './durationOutlier.ts'
import { evidenceGaps } from './evidenceGaps.ts'
import { guideNotSent } from './guideNotSent.ts'
import { lateCheckout } from './lateCheckout.ts'

export type { EvalContext } from './context.ts'

const rules: Rule[] = [arrivalRisk, guideNotSent, lateCheckout, evidenceGaps, durationOutlier]

const severityRank: Record<Severity, number> = { risk: 0, warn: 1, info: 2 }

export function bySeverity(a: Finding, b: Finding): number {
  return severityRank[a.severity] - severityRank[b.severity]
}

/** 한 객실(과 그 작업)에 모든 규칙을 적용해 심각도순으로 반환 */
export function evaluateRoom(ctx: EvalContext): Finding[] {
  return rules.flatMap((rule) => rule(ctx)).sort(bySeverity)
}
