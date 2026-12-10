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

/** 청소가 끝나 입실을 막지 않는 상태인지 (제출 또는 승인). 입실 위험 판정용 */
export function isSubmitted(task: CleaningTask | undefined): boolean {
  return task?.status === 'submitted' || task?.status === 'approved'
}

/**
 * 매니저 결정을 기다리는 작업인지 (제출됨). 증빙·소요 시간 규칙은 검토용 신호라 이때만 낸다.
 * 승인하거나 재청소를 보내면 매니저가 이미 본 것이므로 신호를 거둔다(다시 제출하면 다시 판정).
 */
export function awaitingReview(task: CleaningTask | undefined): task is CleaningTask {
  return task?.status === 'submitted'
}
