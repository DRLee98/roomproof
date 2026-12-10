// 규칙: 객실 유형 기준 대비 소요 시간이 지나치게 짧거나(too-fast) 긴(too-slow) 작업.
// 개인 순위가 아니라 "이 작업을 한 번 더 볼 이유"로만 쓴다. 그래서 검토 대기(제출) 작업에만 낸다.

import { durationRatio, taskDurationMinutes } from '../durations.ts'
import type { Finding } from '../types.ts'
import { awaitingReview, type Rule } from './context.ts'

export const durationOutlier: Rule = ({ room, task, config }) => {
  if (!awaitingReview(task)) return []
  const ratio = durationRatio(task, room.type, config)
  if (ratio === null) return []

  const params = {
    minutes: Math.round(taskDurationMinutes(task) ?? 0),
    baseline: config.baselineMinutes[room.type],
  }
  const base = { roomId: room.id, taskId: task.id, params }

  if (ratio < config.tooFastRatio) {
    return [{ ...base, ruleId: 'too-fast', severity: 'warn', reasonKey: 'finding.tooFast' } satisfies Finding]
  }
  if (ratio > config.tooSlowRatio) {
    return [{ ...base, ruleId: 'too-slow', severity: 'info', reasonKey: 'finding.tooSlow' } satisfies Finding]
  }
  return []
}
