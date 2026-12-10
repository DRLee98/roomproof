// 규칙: 예정 체크아웃이 지났는데 퇴실 기록이 없고, 다음 입실이 가까운 객실.

import { isAfter, minutesBetween } from '../../lib/time.ts'
import { nextArrival, type Rule } from './context.ts'

export const lateCheckout: Rule = ({ now, room, reservations, config }) => {
  const overdue = reservations.find((r) => !r.actualCheckOut && !isAfter(r.checkOut, now))
  if (!overdue) return []

  const next = nextArrival(reservations, now)
  if (!next) return []

  const minutesUntilNext = Math.floor(minutesBetween(now, next.checkIn))
  if (minutesUntilNext > config.lateCheckoutWindowMinutes) return []

  return [
    {
      ruleId: 'late-checkout',
      severity: 'warn',
      roomId: room.id,
      reasonKey: 'finding.lateCheckout',
      params: {
        overdueMinutes: Math.floor(minutesBetween(overdue.checkOut, now)),
        minutesUntilNext,
      },
    },
  ]
}
