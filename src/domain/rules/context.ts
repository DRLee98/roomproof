// 규칙 평가 입력과 규칙 함수 시그니처, 규칙들이 공유하는 예약 조회 헬퍼.

import type { RuleConfig } from '../config.ts'
import type { ChecklistTemplate, CleaningTask, Finding, Reservation, Room } from '../types.ts'
import { isAfter } from '../../lib/time.ts'

export interface EvalContext {
  now: Date
  room: Room
  task?: CleaningTask // 이 객실의 현재 청소 작업 (없으면 미배정)
  template?: ChecklistTemplate
  reservations: Reservation[] // 이 객실의 예약
  config: RuleConfig
}

export type Rule = (ctx: EvalContext) => Finding[]

/** now 이후 가장 먼저 입실하는 예약 */
export function nextArrival(reservations: Reservation[], now: Date): Reservation | undefined {
  return reservations
    .filter((r) => isAfter(r.checkIn, now))
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]
}

/** 주어진 예약 바로 앞에 입실한 예약 (직전 투숙). 그보다 오래된 예약은 보지 않는다 */
export function previousStay(reservations: Reservation[], next: Reservation): Reservation | undefined {
  return reservations
    .filter((r) => r.id !== next.id && isAfter(next.checkIn, r.checkIn))
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))[0]
}

/** 작업이 매니저 검토로 넘어갔는지 (제출 또는 승인) */
export function isSubmitted(task: CleaningTask | undefined): boolean {
  return task?.status === 'submitted' || task?.status === 'approved'
}
