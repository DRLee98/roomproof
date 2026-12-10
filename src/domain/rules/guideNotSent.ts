// 규칙: 체크인 안내 발송 예정 시각이 지났는데 발송 기록이 없는 예약.

import { isAfter, minutesBetween } from '../../lib/time.ts'
import type { Finding } from '../types.ts'
import type { Rule } from './context.ts'

export const guideNotSent: Rule = ({ now, room, reservations }) =>
  reservations
    .filter((r) => !r.guideSentAt && !isAfter(r.guideDueAt, now) && isAfter(r.checkOut, now))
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
