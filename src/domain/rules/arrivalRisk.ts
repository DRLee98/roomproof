// 규칙: 다음 입실이 임박했는데 청소가 제출되지 않은 객실.

import { minutesBetween } from '../../lib/time.ts'
import { isSubmitted, nextArrival, type Rule } from './context.ts'

export const arrivalRisk: Rule = ({ now, room, task, reservations, config }) => {
  const next = nextArrival(reservations, now)
  if (!next || isSubmitted(task)) return []

  const minutesLeft = Math.floor(minutesBetween(now, next.checkIn))
  if (minutesLeft > config.arrivalRiskMinutes) return []

  return [
    {
      ruleId: 'arrival-risk',
      severity: 'risk',
      roomId: room.id,
      taskId: task?.id,
      reasonKey: 'finding.arrivalRisk',
      params: { minutes: minutesLeft },
    },
  ]
}
