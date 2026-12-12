// 서버와 주고받는 JSON 모양. backend/src/main/kotlin/com/roomproof/api/Dto.kt와 짝이다.
// 판정(Finding)은 서버가 규칙으로 계산해 보낸다. 화면은 묶고 정렬하고 번역만 한다.
// 화면이 목록으로 보여 줘야 하는 값(사유 선택, 심각도 필터 등)은 배열로 두고 타입을 배열에서 뽑는다.

export const DEMO_BRANCH_ID = 'b-demo'

export const ROOM_TYPES = ['studio', 'twin', 'suite'] as const
export type RoomType = (typeof ROOM_TYPES)[number]

export type Locale = 'ko' | 'en' | 'vi'
export type ScanSource = 'qr' | 'nfc'

export const SEVERITIES = ['risk', 'warn', 'info'] as const // 심각한 순서
export type Severity = (typeof SEVERITIES)[number]

export type CaptureVia = 'live' | 'file'

export const TASK_STATUSES = ['assigned', 'in_progress', 'submitted', 'approved', 'redo'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export const REDO_REASONS = [
  'bedding_wrinkle',
  'bathroom_wet',
  'hair_found',
  'odor',
  'trash_left',
  'amenity_missing',
  'dust',
  'photo_retake',
  'other',
] as const
export type RedoReason = (typeof REDO_REASONS)[number]

export const RULE_IDS = ['arrival-overdue', 'arrival-risk', 'guide-not-sent', 'late-checkout', 'evidence-gaps', 'too-fast', 'too-slow'] as const
export type RuleId = (typeof RULE_IDS)[number]

export interface Room {
  id: string
  name: string
  type: RoomType
}

export interface Worker {
  id: string
  name: string
}

export interface Reservation {
  id: string
  checkIn: string // ISO
  checkOut: string // ISO, 예정 체크아웃
  actualCheckOut?: string // ISO, 실제 퇴실 기록
  guideDueAt: string // ISO, 체크인 안내 발송 예정 시각
  guideSentAt?: string
}

export interface ChecklistItem {
  id: string
  labelKey: string
  referencePhotoId: string
  referencePhotoUrl?: string
}

export interface ChecklistTemplate {
  id: string
  version: number
  roomType: RoomType
  items: ChecklistItem[]
}

/** 작업을 시작할 때 고정한 점검표 */
export interface ChecklistSnapshot {
  templateId: string
  version: number
  lockedAt: string
  items: ChecklistItem[]
}

export interface Evidence {
  itemId: string
  photoId: string
  photoUrl?: string
  capturedAt: string
  capturedVia: CaptureVia
  current: boolean // 이번 회차 사진인지. 재청소로 다시 시작하면 지난 회차 사진은 false
}

export interface ScanRecord {
  source: ScanSource
  startedAt: string
  endedAt?: string // 제출 시각
}

export interface RedoRequest {
  reason: RedoReason
  note?: string
  requestedAt: string
  itemIds: string[] // 다시 할 항목. 나머지 항목은 지난 회차 사진을 그대로 쓴다
}

export interface CleaningTask {
  id: string
  workerId: string
  status: TaskStatus
  scan?: ScanRecord
  checklist?: ChecklistSnapshot
  evidence: Evidence[]
  redo?: RedoRequest // 마지막 재청소 요청
  redoHistory: RedoRequest[] // 재청소 요청 이력, 요청 순
  approvedAt?: string
  version: number
}

export interface Finding {
  ruleId: RuleId
  severity: Severity
  taskId?: string
  reasonKey: string // i18n 키
  params: Record<string, string | number>
}

/** 객실 하나의 지금 상태: 현재 작업, 예약, 서버가 지금 시각으로 계산한 판정 */
export interface RoomState {
  room: Room
  task?: CleaningTask
  reservations: Reservation[]
  findings: Finding[] // 심각도순
  /**
   * 기준 예약 id: 이 객실이 맞춰야 할 입실. 입실 시각이 지났어도 입실 준비(청소 승인, 출입 안내)가 끝나기 전이면
   * 그 예약을 가리킨다. 서버가 정하고 화면은 다시 고르지 않는다. 입실이 없으면 빠진다
   */
  arrivalId?: string
}

export interface BoardSnapshot {
  branchId: string
  seq: number // 이 시점까지의 이벤트 번호. 이보다 큰 이벤트만 이어서 적용한다
  serverTime: string
  seededAt?: string
  baselineMinutes: Record<RoomType, number>
  durationRatios: { tooFast: number; tooSlow: number }
  rooms: RoomState[]
  workers: Worker[]
  templates: ChecklistTemplate[]
}

/** 웹소켓 이벤트이자 쓰기 API의 응답 */
export type BoardEvent = { type: 'room'; seq: number; room: RoomState } | { type: 'reset'; seq: number }
