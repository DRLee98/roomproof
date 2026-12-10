// 매니저 "오늘 입실 관제" 화면의 데이터: 객실마다 규칙을 돌리고, 손댈 객실 → 입실 예정 → 나머지 순으로 묶는다.
// React 없이 순수 함수로 두어 node:test로 정렬과 묶음을 확인한다.

import type { RuleConfig } from '../../domain/config.ts'
import { checklistItems } from '../../domain/checklist.ts'
import { taskDurationMinutes } from '../../domain/durations.ts'
import { bySeverity, evaluateRoom } from '../../domain/rules/index.ts'
import { nextArrival, previousStay } from '../../domain/rules/context.ts'
import type { ChecklistItem, ChecklistTemplate, CleaningTask, Evidence, Finding, Reservation, Room, Severity, Worker } from '../../domain/types.ts'
import { minutesBetween } from '../../lib/time.ts'

/** 이 시간 안에 입실하면 "입실 예정"에 넣는다. 자정을 넘는 시연에서도 같은 장면이 나오게 달력 날짜 대신 시간 폭을 쓴다 */
export const ARRIVAL_HORIZON_MINUTES = 24 * 60

const SEVERITY_RANK: Record<Severity, number> = { risk: 0, warn: 1, info: 2 }

export interface BoardInput {
  now: Date
  rooms: Room[]
  reservations: Reservation[]
  tasks: CleaningTask[]
  templates: ChecklistTemplate[]
  workers: Worker[]
  config: RuleConfig
}

export interface BoardRow {
  room: Room
  task?: CleaningTask
  worker?: Worker
  template?: ChecklistTemplate
  reservations: Reservation[] // 이 객실의 예약, 입실 시각순
  arrival?: Reservation // 지금 이후 첫 입실 (시간 폭과 무관)
  previous?: Reservation // 그 입실 직전 투숙
  minutesToArrival?: number
  findings: Finding[] // 심각도순
  severity?: Severity // 가장 높은 심각도
  needsReview: boolean // 제출됐고 매니저 결정을 기다림
}

export interface Board {
  attention: BoardRow[] // 예외가 있는 객실: 심각도 → 입실 시각 → 호실
  arriving: BoardRow[] // 예외 없이 시간 폭 안에 입실: 입실 시각순
  quiet: BoardRow[] // 그 밖: 호실순
  counts: { attention: number; risk: number; warn: number; info: number; review: number; arriving: number }
}

/** 객실의 현재 작업: 가장 늦게 시작한 작업, 시작 전 작업이 있으면 그것 (재배정된 새 작업) */
export function currentTask(tasks: CleaningTask[]): CleaningTask | undefined {
  const key = (t: CleaningTask) => t.scan?.startedAt ?? '￿' // 시작 전은 가장 뒤로
  return [...tasks].sort((a, b) => key(a).localeCompare(key(b)) || a.id.localeCompare(b.id)).at(-1)
}

const byRoomName = (a: BoardRow, b: BoardRow) => a.room.name.localeCompare(b.room.name, 'ko', { numeric: true })
const byArrival = (a: BoardRow, b: BoardRow) =>
  (a.arrival?.checkIn ?? '￿').localeCompare(b.arrival?.checkIn ?? '￿') || byRoomName(a, b)

export function buildRow(input: BoardInput, room: Room): BoardRow {
  const { now, config } = input
  const reservations = input.reservations.filter((r) => r.roomId === room.id).sort((a, b) => a.checkIn.localeCompare(b.checkIn))
  const task = currentTask(input.tasks.filter((t) => t.roomId === room.id))
  const template = input.templates.find((t) => t.roomType === room.type)
  const arrival = nextArrival(reservations, now)
  const findings = evaluateRoom({ now, room, task, template, reservations, config }).sort(bySeverity)
  return {
    room,
    task,
    worker: task && input.workers.find((w) => w.id === task.workerId),
    template,
    reservations,
    arrival,
    previous: arrival && previousStay(reservations, arrival),
    minutesToArrival: arrival && Math.floor(minutesBetween(now, arrival.checkIn)),
    findings,
    severity: findings[0]?.severity,
    needsReview: task?.status === 'submitted',
  }
}

export function buildBoard(input: BoardInput): Board {
  const rows = input.rooms.map((room) => buildRow(input, room))
  const attention = rows
    .filter((r) => r.findings.length > 0)
    .sort((a, b) => SEVERITY_RANK[a.severity!] - SEVERITY_RANK[b.severity!] || byArrival(a, b))
  const calm = rows.filter((r) => r.findings.length === 0)
  const soon = (r: BoardRow) => r.minutesToArrival !== undefined && r.minutesToArrival <= ARRIVAL_HORIZON_MINUTES
  const arriving = calm.filter(soon).sort(byArrival)
  const quiet = calm.filter((r) => !soon(r)).sort(byRoomName)
  return {
    attention,
    arriving,
    quiet,
    counts: {
      attention: attention.length,
      risk: attention.filter((r) => r.severity === 'risk').length,
      warn: attention.filter((r) => r.severity === 'warn').length,
      info: attention.filter((r) => r.severity === 'info').length,
      review: rows.filter((r) => r.needsReview).length,
      arriving: rows.filter(soon).length,
    },
  }
}

export interface PhotoPair {
  item: ChecklistItem
  evidence?: Evidence // 같은 항목을 여러 번 찍었으면 마지막 사진
}

/** 점검 항목마다 기준 사진과 찍은 사진을 짝짓는다. 항목은 작업에 고정된 점검표 기준 */
export function photoPairs(task: CleaningTask, template?: ChecklistTemplate): PhotoPair[] {
  const items = checklistItems(task, template) ?? []
  return items.map((item) => ({
    item,
    evidence: task.evidence.filter((e) => e.itemId === item.id).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)).at(-1),
  }))
}

export interface TaskSummary {
  minutes?: number // 제출 전이면 없음
  baseline: number
  photoCount: number
  fromFile: number
}

export function summarizeTask(task: CleaningTask, room: Room, config: RuleConfig): TaskSummary {
  const minutes = taskDurationMinutes(task)
  return {
    ...(minutes !== null && { minutes: Math.round(minutes) }),
    baseline: config.baselineMinutes[room.type],
    photoCount: task.evidence.length,
    fromFile: task.evidence.filter((e) => e.capturedVia === 'file').length,
  }
}
