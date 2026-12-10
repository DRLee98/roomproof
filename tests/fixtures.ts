// 테스트용 객체 생성 헬퍼. 기준 시각 NOW에서 분 단위로 상대 시각을 만든다.

import { defaultConfig } from '../src/domain/config.ts'
import type { EvalContext } from '../src/domain/rules/index.ts'
import type { ChecklistTemplate, CleaningTask, Evidence, Reservation, Room } from '../src/domain/types.ts'

export const NOW = new Date('2026-12-12T05:00:00.000Z') // KST 14:00

export function at(minutesFromNow: number): string {
  return new Date(NOW.getTime() + minutesFromNow * 60_000).toISOString()
}

export const room: Room = { id: 'r-101', branchId: 'b-1', name: '101', type: 'studio' }

export const template: ChecklistTemplate = {
  id: 'tpl-studio',
  version: 1,
  roomType: 'studio',
  items: [
    { id: 'bed', labelKey: 'item.bed', referencePhotoId: 'ref-bed' },
    { id: 'bath', labelKey: 'item.bath', referencePhotoId: 'ref-bath' },
    { id: 'trash', labelKey: 'item.trash', referencePhotoId: 'ref-trash' },
  ],
}

export function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'res-1',
    roomId: room.id,
    checkIn: at(180),
    checkOut: at(24 * 60),
    guideDueAt: at(120),
    ...overrides,
  }
}

export function evidence(itemId: string, minute: number, via: Evidence['capturedVia'] = 'live'): Evidence {
  return { itemId, photoId: `p-${itemId}`, capturedAt: at(minute), capturedVia: via }
}

/** 30분 전에 시작해 지금 제출한 정상 작업 (스튜디오 기준 30분) */
export function task(overrides: Partial<CleaningTask> = {}): CleaningTask {
  return {
    id: 't-1',
    roomId: room.id,
    workerId: 'w-1',
    status: 'submitted',
    scan: { source: 'qr', startedAt: at(-30), endedAt: at(0) },
    evidence: [evidence('bed', -25), evidence('bath', -15), evidence('trash', -2)],
    ...overrides,
  }
}

export function ctx(overrides: Partial<EvalContext> = {}): EvalContext {
  return { now: NOW, room, template, reservations: [], config: defaultConfig, ...overrides }
}
