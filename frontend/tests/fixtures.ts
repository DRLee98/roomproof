// 테스트용 서버 응답 조각. 모양은 src/api/types.ts(= 백엔드 Dto.kt)를 따른다.

import type { BoardSnapshot, ChecklistTemplate, CleaningTask, Evidence, Finding, Reservation, RoomState, RoomType } from '../src/api/types.ts'

export const NOW = new Date('2026-12-12T04:43:00.000Z') // KST 13:43

/** NOW 기준 분 단위 시각(ISO) */
export const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString()

export const template: ChecklistTemplate = {
  id: 'tpl-studio',
  version: 3,
  roomType: 'studio',
  items: ['bed', 'bath', 'towel', 'floor'].map((id) => ({ id, labelKey: `item.${id}`, referencePhotoId: `ref-${id}`, referencePhotoUrl: `/seed/${id}-ref.svg` })),
}

export function reservation(over: Partial<Reservation> = {}): Reservation {
  return { id: 'res-1', checkIn: at(120), checkOut: at(24 * 60), guideDueAt: at(60), ...over }
}

export function evidence(itemId: string, minutes: number, over: Partial<Evidence> = {}): Evidence {
  return { itemId, photoId: `ph-${itemId}-${minutes}`, photoUrl: `/api/photos/ph-${itemId}`, capturedAt: at(minutes), capturedVia: 'live', current: true, ...over }
}

export function task(over: Partial<CleaningTask> = {}): CleaningTask {
  return { id: 't-1', workerId: 'w-1', status: 'assigned', evidence: [], version: 0, ...over }
}

export function finding(over: Partial<Finding> = {}): Finding {
  return { ruleId: 'arrival-risk', severity: 'risk', reasonKey: 'finding.arrivalRisk', params: { minutes: 45 }, ...over }
}

export function roomState(name: string, over: Partial<Omit<RoomState, 'room'>> & { type?: RoomType } = {}): RoomState {
  const { type = 'studio', ...rest } = over
  return { room: { id: `r-${name}`, name, type }, reservations: [], findings: [], ...rest }
}

export function snapshot(rooms: RoomState[], seq = 100): BoardSnapshot {
  return {
    branchId: 'b-demo',
    seq,
    serverTime: NOW.toISOString(),
    seededAt: at(-10),
    baselineMinutes: { studio: 30, twin: 40, suite: 60 },
    durationRatios: { tooFast: 0.5, tooSlow: 2 },
    rooms,
    workers: [{ id: 'w-1', name: 'Nguyễn Linh' }, { id: 'w-2', name: '박지수' }],
    templates: [template],
  }
}
