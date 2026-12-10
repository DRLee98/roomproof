// 도메인 핵심 타입. 다른 계층을 import하지 않는다.

export type RoomType = 'studio' | 'twin' | 'suite' // 가정값
export type Locale = 'ko' | 'en' | 'vi'
export type ScanSource = 'qr' | 'nfc'
export type Severity = 'info' | 'warn' | 'risk'
export type CaptureVia = 'live' | 'file'
export type TaskStatus = 'assigned' | 'in_progress' | 'submitted' | 'approved' | 'redo'

export type RedoReason =
  | 'bedding_wrinkle'
  | 'bathroom_wet'
  | 'hair_found'
  | 'odor'
  | 'trash_left'
  | 'amenity_missing'
  | 'dust'
  | 'other'

export interface Room {
  id: string
  branchId: string
  name: string
  type: RoomType
}

export interface Reservation {
  id: string
  roomId: string
  checkIn: string // ISO
  checkOut: string // ISO, 예정 체크아웃
  actualCheckOut?: string // ISO, 실제 퇴실 기록
  guideDueAt: string // ISO, 체크인 안내 발송 예정 시각
  guideSentAt?: string // ISO
}

export interface ChecklistItem {
  id: string
  labelKey: string
  referencePhotoId: string
}

export interface ChecklistTemplate {
  id: string
  version: number // 항목을 바꿀 때마다 올린다
  roomType: RoomType
  items: ChecklistItem[]
}

/** 작업을 시작할 때 고정한 점검표. 이후 템플릿이 바뀌어도 이 작업은 이 항목으로 판정한다 */
export interface ChecklistSnapshot {
  templateId: string
  version: number
  items: ChecklistItem[]
  lockedAt: string // ISO
}

export interface Evidence {
  itemId: string
  photoId: string
  capturedAt: string // ISO
  capturedVia: CaptureVia
}

export interface ScanRecord {
  source: ScanSource
  startedAt: string // ISO
  endedAt?: string // ISO, 제출 시각
}

export interface RedoRequest {
  reason: RedoReason
  note?: string // reason === 'other'일 때만
  requestedAt: string // ISO
}

export interface CleaningTask {
  id: string
  roomId: string
  workerId: string
  status: TaskStatus
  scan?: ScanRecord // 스캔 전에는 없음
  checklist?: ChecklistSnapshot // 시작 전, 또는 고정 기능 이전에 시작한 작업은 없음
  evidence: Evidence[]
  redo?: RedoRequest
}

export type RuleId =
  | 'arrival-risk'
  | 'guide-not-sent'
  | 'late-checkout'
  | 'evidence-gaps'
  | 'too-fast'
  | 'too-slow'

export interface Finding {
  ruleId: RuleId
  severity: Severity
  roomId: string
  taskId?: string
  reasonKey: string // i18n 키
  params: Record<string, string | number>
}
