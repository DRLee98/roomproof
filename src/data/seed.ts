// 데모 데이터. 한 지점 16객실, 작업자 3명, 오늘 입실과 청소 상태를 now 기준 상대 시각으로 만든다.
// 언제 열어도 규칙 6종이 모두 한 번 이상 걸리도록 짰고, 객실별로 기대하는 예외는 tests/seed.test.ts가 고정한다.
// 실제 운영의 "정오 안내" 같은 시각 규칙 대신 상대 시각을 쓰는 이유: 시연 시각과 무관하게 같은 장면이 나와야 해서.

import { lockChecklist } from '../domain/checklist.ts'
import type { ChecklistTemplate, CleaningTask, Evidence, RedoReason, Reservation, Room, RoomType, TaskStatus, Worker } from '../domain/types.ts'
import type { SeedData, StoredPhoto } from './repository.ts'

export const DEMO_BRANCH_ID = 'b-demo'

const MINUTE = 60_000

/** now를 10분 단위로 내린 시각. 화면에 14:30처럼 보이게 */
function baseOf(now: Date): number {
  return Math.floor(now.getTime() / (10 * MINUTE)) * 10 * MINUTE
}

const ITEMS = [
  { id: 'bed', labelKey: 'item.bed', referencePhotoId: 'ref-bed' },
  { id: 'bath', labelKey: 'item.bath', referencePhotoId: 'ref-bath' },
  { id: 'towel', labelKey: 'item.towel', referencePhotoId: 'ref-towel' },
  { id: 'floor', labelKey: 'item.floor', referencePhotoId: 'ref-floor' },
] as const

const PHOTOS: StoredPhoto[] = [
  { id: 'ref-bed', kind: 'url', url: '/seed/bed-ref.svg' },
  { id: 'ref-bath', kind: 'url', url: '/seed/bath-ref.svg' },
  { id: 'ref-towel', kind: 'url', url: '/seed/amenity-ref.svg' },
  { id: 'ref-floor', kind: 'url', url: '/seed/entry-ref.svg' },
  { id: 'shot-bed', kind: 'url', url: '/seed/bed-shot.svg' },
  { id: 'shot-bed-messy', kind: 'url', url: '/seed/bed-shot-messy.svg' },
  { id: 'shot-bath', kind: 'url', url: '/seed/bath-shot.svg' },
  { id: 'shot-bath-missing', kind: 'url', url: '/seed/bath-shot-missing.svg' },
  { id: 'shot-towel', kind: 'url', url: '/seed/amenity-shot.svg' },
  { id: 'shot-floor', kind: 'url', url: '/seed/entry-shot.svg' },
]

const WORKERS: Worker[] = [
  { id: 'w-hana', branchId: DEMO_BRANCH_ID, name: '김하나' },
  { id: 'w-linh', branchId: DEMO_BRANCH_ID, name: 'Nguyễn Linh' },
  { id: 'w-minsu', branchId: DEMO_BRANCH_ID, name: '박민수' },
]

const ROOM_TYPES_BY_NAME: Record<string, RoomType> = {
  '201': 'studio', '202': 'studio', '203': 'twin', '204': 'studio',
  '301': 'twin', '302': 'studio', '303': 'studio', '304': 'twin',
  '401': 'suite', '402': 'twin', '403': 'studio', '404': 'studio',
  '501': 'suite', '502': 'twin', '503': 'studio', '504': 'studio',
}

type ShotId = 'shot-bed' | 'shot-bed-messy' | 'shot-bath' | 'shot-bath-missing' | 'shot-towel' | 'shot-floor'
/** [항목, 사진, 촬영 시각(분), 앨범에서 올렸는지] */
type Shot = [item: (typeof ITEMS)[number]['id'], photo: ShotId, minute: number, fromFile?: boolean]

interface TaskPlan {
  worker: string
  status: TaskStatus
  start?: number // 분, 없으면 시작 전
  end?: number // 분, 제출 시각
  shots?: Shot[]
  redo?: RedoReason
}

/** 객실 하나의 오늘 장면: 직전 투숙, 다음 입실, 청소 작업 */
interface RoomPlan {
  previous?: { checkOut: number; leftAt?: number } // 직전 투숙의 예정·실제 퇴실 (분)
  next?: { checkIn: number; guideDue?: number; guideSent?: boolean }
  staying?: true // 투숙 중이라 오늘 청소 없음
  task?: TaskPlan
}

const spread = (start: number, photos: [Shot[1], Shot[1], Shot[1], Shot[1]]): Shot[] =>
  ITEMS.map((item, i) => [item.id, photos[i], start + 6 + i * 6])
const NORMAL: [Shot[1], Shot[1], Shot[1], Shot[1]] = ['shot-bed', 'shot-bath', 'shot-towel', 'shot-floor']

/** 시나리오. 숫자는 now를 10분 단위로 내린 시각 기준 분(음수는 과거) */
const PLAN: Record<string, RoomPlan> = {
  // 정상: 오전에 끝나 승인, 오후 입실
  '201': { previous: { checkOut: -300, leftAt: -320 }, next: { checkIn: 200 }, task: { worker: 'w-hana', status: 'approved', start: -180, end: -150, shots: spread(-180, NORMAL) } },
  // 오늘 입실도 청소도 없음
  '202': {},
  // 입실 위험: 50분 뒤 입실인데 아직 사진 1장
  '203': { previous: { checkOut: -200, leftAt: -210 }, next: { checkIn: 50 }, task: { worker: 'w-minsu', status: 'in_progress', start: -25, shots: [['bed', 'shot-bed', -15]] } },
  // 시작 전, 입실은 여유
  '204': { previous: { checkOut: -180, leftAt: -120 }, next: { checkIn: 240 }, task: { worker: 'w-minsu', status: 'assigned' } },
  // 진행 중, 입실까지 2시간 가까이
  '301': { previous: { checkOut: -240, leftAt: -250 }, next: { checkIn: 115 }, task: { worker: 'w-hana', status: 'in_progress', start: -33, shots: [['bed', 'shot-bed', -24], ['bath', 'shot-bath', -12]] } },
  // 정상 제출, 검토 대기
  '302': { previous: { checkOut: -240, leftAt: -260 }, next: { checkIn: 260 }, task: { worker: 'w-linh', status: 'submitted', start: -45, end: -14, shots: spread(-45, NORMAL) } },
  // 연박 투숙 중
  '303': { staying: true },
  // 안내 미발송: 청소는 승인됐지만 80분 뒤 입실할 손님에게 출입 안내가 안 감
  '304': { previous: { checkOut: -260, leftAt: -270 }, next: { checkIn: 80, guideDue: -100, guideSent: false }, task: { worker: 'w-hana', status: 'approved', start: -200, end: -160, shots: spread(-200, NORMAL) } },
  // 너무 느림: 스위트 기준 60분에 130분
  '401': { previous: { checkOut: -330, leftAt: -340 }, next: { checkIn: 300 }, task: { worker: 'w-hana', status: 'submitted', start: -135, end: -5, shots: [['bed', 'shot-bed', -120], ['bath', 'shot-bath', -80], ['towel', 'shot-towel', -40], ['floor', 'shot-floor', -10]] } },
  // 체크아웃 지연: 예정 퇴실 160분 지났는데 퇴실 기록 없음, 80분 뒤 다음 입실
  '402': { previous: { checkOut: -160 }, next: { checkIn: 80 }, task: { worker: 'w-linh', status: 'assigned' } },
  // 사진 확인 필요: 욕실 사진 없음 + 수건 사진은 앨범에서
  '403': { previous: { checkOut: -200, leftAt: -210 }, next: { checkIn: 170 }, task: { worker: 'w-minsu', status: 'submitted', start: -40, end: -10, shots: [['bed', 'shot-bed', -34], ['towel', 'shot-towel', -22, true], ['floor', 'shot-floor', -13]] } },
  // 재청소 요청: 침구 주름
  '404': { previous: { checkOut: -230, leftAt: -240 }, next: { checkIn: 200 }, task: { worker: 'w-linh', status: 'redo', start: -90, end: -60, shots: [['bed', 'shot-bed-messy', -84], ['bath', 'shot-bath', -76], ['towel', 'shot-towel', -70], ['floor', 'shot-floor', -63]], redo: 'bedding_wrinkle' } },
  // 정상 승인, 오늘 입실 없음
  '501': { previous: { checkOut: -300, leftAt: -310 }, task: { worker: 'w-linh', status: 'approved', start: -280, end: -230, shots: spread(-280, NORMAL) } },
  // 몰아찍기: 35분 청소했지만 사진 4장을 마지막 1분 남짓에
  '502': { previous: { checkOut: -200, leftAt: -205 }, next: { checkIn: 230 }, task: { worker: 'w-linh', status: 'submitted', start: -35, end: 0, shots: [['bed', 'shot-bed', -1.5], ['bath', 'shot-bath-missing', -1], ['towel', 'shot-towel', -0.6], ['floor', 'shot-floor', -0.2]] } },
  // 너무 빠름: 스튜디오 기준 30분에 12분
  '503': { previous: { checkOut: -150, leftAt: -160 }, next: { checkIn: 90 }, task: { worker: 'w-minsu', status: 'submitted', start: -14, end: -2, shots: [['bed', 'shot-bed', -13], ['bath', 'shot-bath', -10], ['towel', 'shot-towel', -7], ['floor', 'shot-floor', -4]] } },
  // 시작 전, 오늘 입실 없음
  '504': { previous: { checkOut: -150, leftAt: -170 }, task: { worker: 'w-hana', status: 'assigned' } },
}

export function buildSeed(now: Date): SeedData {
  const base = baseOf(now)
  const at = (minute: number) => new Date(base + minute * MINUTE).toISOString()

  const templates: ChecklistTemplate[] = (['studio', 'twin', 'suite'] as const).map((roomType) => ({
    id: `tpl-${roomType}`,
    version: 1,
    roomType,
    items: ITEMS.map((item) => ({ ...item })),
  }))
  const templateOf = (type: RoomType) => templates.find((t) => t.roomType === type)!

  const rooms: Room[] = []
  const reservations: Reservation[] = []
  const tasks: CleaningTask[] = []

  for (const [name, plan] of Object.entries(PLAN)) {
    const room: Room = { id: `r-${name}`, branchId: DEMO_BRANCH_ID, name, type: ROOM_TYPES_BY_NAME[name] }
    rooms.push(room)

    if (plan.staying) {
      reservations.push({ id: `res-${name}-stay`, roomId: room.id, checkIn: at(-26 * 60), checkOut: at(20 * 60), guideDueAt: at(-28 * 60), guideSentAt: at(-28 * 60) })
    }
    if (plan.previous) {
      const { checkOut, leftAt } = plan.previous
      reservations.push({
        id: `res-${name}-prev`,
        roomId: room.id,
        checkIn: at(checkOut - 24 * 60 + 60),
        checkOut: at(checkOut),
        ...(leftAt !== undefined && { actualCheckOut: at(leftAt) }),
        guideDueAt: at(checkOut - 24 * 60 - 120),
        guideSentAt: at(checkOut - 24 * 60 - 120),
      })
    }
    if (plan.next) {
      const { checkIn, guideDue = -120, guideSent = true } = plan.next
      reservations.push({
        id: `res-${name}-next`,
        roomId: room.id,
        checkIn: at(checkIn),
        checkOut: at(checkIn + 20 * 60),
        guideDueAt: at(guideDue),
        ...(guideSent && { guideSentAt: at(guideDue) }),
      })
    }
    if (plan.task) {
      const { worker, status, start, end, shots = [], redo } = plan.task
      const evidence: Evidence[] = shots.map(([itemId, photoId, minute, fromFile]) => ({
        itemId,
        photoId,
        capturedAt: at(minute),
        capturedVia: fromFile ? 'file' : 'live',
      }))
      tasks.push({
        id: `t-${name}`,
        roomId: room.id,
        workerId: worker,
        status,
        ...(start !== undefined && {
          scan: { source: 'qr' as const, startedAt: at(start), ...(end !== undefined && { endedAt: at(end) }) },
          checklist: lockChecklist(templateOf(room.type), new Date(base + start * MINUTE)),
        }),
        evidence,
        ...(redo && { redo: { reason: redo, requestedAt: at((end ?? 0) + 10) } }),
        ...(status === 'approved' && end !== undefined && { approvedAt: at(end + 20) }),
      })
    }
  }

  return {
    seededAt: new Date(base).toISOString(),
    rooms,
    workers: WORKERS.map((w) => ({ ...w })),
    templates,
    reservations,
    tasks,
    photos: PHOTOS.map((p) => ({ ...p })),
  }
}
