// 매니저 "오늘 입실 관제" 화면의 데이터: 서버가 계산한 판정으로 손댈 객실 → 입실 예정 → 나머지 순으로 묶는다.
// React 없이 순수 함수로 두어 node:test로 정렬과 묶음을 확인한다.

import type { ChecklistTemplate, CleaningTask, Finding, Reservation, Room, RoomState, Severity, Worker } from '../../api/types.ts'
import { hasMessage } from '../../i18n/index.ts'
import { arrivalOf, isPassed, minutesUntil, photoPairs, photosComplete, previousStay } from '../../lib/rooms.ts'

export { photoPairs, type PhotoPair } from '../../lib/rooms.ts'

/** 이 시간 안에 입실하면 "입실 예정"에 넣는다. 자정을 넘는 시연에서도 같은 장면이 나오게 달력 날짜 대신 시간 폭을 쓴다 */
export const ARRIVAL_HORIZON_MINUTES = 24 * 60

const SEVERITY_RANK: Record<Severity, number> = { risk: 0, warn: 1, info: 2 }

export interface BoardInput {
  now: Date
  rooms: RoomState[]
  templates: ChecklistTemplate[]
  workers: Worker[]
}

export interface BoardRow {
  room: Room
  task?: CleaningTask
  worker?: Worker
  template?: ChecklistTemplate
  reservations: Reservation[] // 이 객실의 예약, 입실 시각순
  arrival?: Reservation // 기준 입실: 서버가 정한 기준 예약(입실 준비 전이면 이미 지났을 수 있음)
  passed: boolean // 기준 입실 시각이 지났음
  previous?: Reservation // 그 입실 직전 투숙
  minutesToArrival?: number // 입실이 지났으면 0 이하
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

const ms = (iso: string) => Date.parse(iso)
const LAST = Number.POSITIVE_INFINITY

const byRoomName = (a: BoardRow, b: BoardRow) => a.room.name.localeCompare(b.room.name, 'ko', { numeric: true })
const byArrival = (a: BoardRow, b: BoardRow) => (a.arrival ? ms(a.arrival.checkIn) : LAST) - (b.arrival ? ms(b.arrival.checkIn) : LAST) || byRoomName(a, b)

/**
 * 판정의 "할 일" 문구 키. 같은 규칙이라도 이유에 따라 할 일이 다르면 이유별 키(action.<reasonKey>)를, 없으면 규칙의 키를 쓴다.
 * 예: 입실 지연이 제출 전이면 청소를 서두를 일, 제출 뒤면 사진을 바로 볼 일
 */
export function actionKey(f: Pick<Finding, 'ruleId' | 'reasonKey'>): string {
  const specific = `action.${f.reasonKey}`
  return hasMessage(specific) ? specific : `action.${f.ruleId}`
}

/** 사진을 다 찍고 제출만 남았을 때 바꿔 보여 줄 할 일. 담당자를 붙이거나 서두르게 할 일이 아니다(인물 테스트 M4) */
const SUBMIT_ONLY_RULES = new Set(['arrival-risk', 'arrival-overdue'])

/**
 * 판정마다 보여 줄 "할 일" 문구 키. 앞 판정과 같은 문구면 undefined라 한 번만 보인다.
 * 청소 중인데 사진을 다 찍었으면 입실 위험·지연의 할 일은 "제출만 남음"으로 바꾼다.
 */
export function actionKeys(row: Pick<BoardRow, 'task' | 'findings' | 'template'>): (string | undefined)[] {
  const { task } = row
  const submitOnly = task?.status === 'in_progress' && photosComplete(photoPairs(task, row.template))
  const seen = new Set<string>()
  return row.findings.map((f) => {
    const key = submitOnly && SUBMIT_ONLY_RULES.has(f.ruleId) ? 'action.submitOnly' : actionKey(f)
    if (seen.has(key)) return undefined
    seen.add(key)
    return key
  })
}

export function buildRow(input: BoardInput, state: RoomState): BoardRow {
  const { now } = input
  const { room, task, findings } = state
  const reservations = [...state.reservations].sort((a, b) => ms(a.checkIn) - ms(b.checkIn))
  const arrival = arrivalOf(state)
  return {
    room,
    task,
    worker: task && input.workers.find((w) => w.id === task.workerId),
    template: input.templates.find((t) => t.roomType === room.type),
    reservations,
    arrival,
    previous: arrival && previousStay(reservations, arrival),
    passed: isPassed(arrival, now),
    minutesToArrival: minutesUntil(arrival, now),
    findings,
    severity: findings[0]?.severity,
    needsReview: task?.status === 'submitted',
  }
}

export function buildBoard(input: BoardInput): Board {
  const rows = input.rooms.map((state) => buildRow(input, state))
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

/** 출입 안내를 아직 보내지 않은 객실(안내 미발송 경보가 있는 줄). 화면 위 띠에 안내를 보낼 때까지 고정한다. 호실순 */
export function guidePending(board: Board): BoardRow[] {
  return board.attention.filter((r) => r.findings.some((f) => f.ruleId === 'guide-not-sent')).sort(byRoomName)
}

export interface TaskSummary {
  minutes?: number // 제출 전이면 없음
  baseline: number
}

export function summarizeTask(task: CleaningTask, room: Room, baselineMinutes: Record<Room['type'], number>): TaskSummary {
  const { scan } = task
  return {
    ...(scan?.endedAt && { minutes: Math.round((ms(scan.endedAt) - ms(scan.startedAt)) / 60_000) }),
    baseline: baselineMinutes[room.type],
  }
}
