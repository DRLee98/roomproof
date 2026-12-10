// 규칙: 다음 입실 직전 투숙의 예정 체크아웃이 지났는데 퇴실 기록이 없고, 다음 입실이 가까운 객실.
// 직전 투숙만 본다. 그보다 오래된 예약의 퇴실 기록 누락은 다음 입실을 막지 않으므로 신호로 쓰지 않는다.

import { isAfter, minutesBetween } from '../../lib/time.ts'
import { nextArrival, previousStay, type Rule } from './context.ts'

export const lateCheckout: Rule = ({ now, room, reservations, config }) => {
  const next = nextArrival(reservations, now)
  if (!next) return []

  const previous = previousStay(reservations, next)
  if (!previous || previous.actualCheckOut || isAfter(previous.checkOut, now)) return []

  const minutesUntilNext = Math.floor(minutesBetween(now, next.checkIn))
  if (minutesUntilNext > config.lateCheckoutWindowMinutes) return []

  return [
    {
      ruleId: 'late-checkout',
      severity: 'warn',
      roomId: room.id,
      reasonKey: 'finding.lateCheckout',
      params: {
        overdueMinutes: Math.floor(minutesBetween(previous.checkOut, now)),
        minutesUntilNext,
      },
    },
  ]
}
