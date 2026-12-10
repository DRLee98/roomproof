// 규칙: 체크인 안내 발송 예정 시각이 지났는데 발송 기록이 없는 예약.
// 경보 기간: 발송 예정 시각 ~ 체크인 + guideAlertGraceMinutes.
// 체크인 직후는 안내가 없으면 입실이 막히는 가장 위험한 구간이라 유지하고,
// 그 뒤에는 투숙객이 다른 경로로 입실했거나 이미 문의했을 가능성이 커 매니저 큐의 잡음이 된다.

import { addMinutes, isAfter, minutesBetween } from '../../lib/time.ts'
import type { Finding } from '../types.ts'
import type { Rule } from './context.ts'

export const guideNotSent: Rule = ({ now, room, reservations, config }) =>
  reservations
    .filter((r) => {
      if (r.guideSentAt || isAfter(r.guideDueAt, now)) return false
      return isAfter(addMinutes(r.checkIn, config.guideAlertGraceMinutes), now)
    })
    .map(
      (r): Finding => ({
        ruleId: 'guide-not-sent',
        severity: 'risk',
        roomId: room.id,
        reasonKey: 'finding.guideNotSent',
        params: {
          reservationId: r.id,
          overdueMinutes: Math.floor(minutesBetween(r.guideDueAt, now)),
        },
      }),
    )
