// 저장소 인터페이스. 화면은 이 인터페이스만 보고, 구현체(메모리, IndexedDB)는 앱 시작 지점에서 고른다.
// 규칙 결과(Finding)는 저장하지 않는다: 입실 임박·안내 미발송·체크아웃 지연은 시각에 따라 바뀌므로
// 화면을 열 때마다 evaluateRoom으로 다시 계산하고, 매니저의 결정은 작업 상태(approved, redo)로 남긴다.

import type { ChecklistTemplate, CleaningTask, Reservation, Room, RoomType, TaskStatus, Worker } from '../domain/types.ts'

export type StoredPhoto =
  | { id: string; kind: 'blob'; blob: Blob } // 현장에서 찍은 사진
  | { id: string; kind: 'url'; url: string } // 시드의 기준·예시 사진 (public/seed)

export interface TaskFilter {
  roomId?: string
  workerId?: string
  status?: TaskStatus
}

/** 데모 데이터 한 벌. replaceAll로 통째로 넣는다 */
export interface SeedData {
  seededAt: string // ISO, 시드 시각을 계산한 기준
  rooms: Room[]
  workers: Worker[]
  templates: ChecklistTemplate[]
  reservations: Reservation[]
  tasks: CleaningTask[]
  photos: StoredPhoto[]
}

export interface Repository {
  /** 호실 이름순 */
  listRooms(branchId: string): Promise<Room[]>
  getRoom(roomId: string): Promise<Room | undefined>
  /** 이름순 */
  listWorkers(branchId: string): Promise<Worker[]>
  /** 객실 유형마다 현재 점검표 하나 */
  getTemplate(type: RoomType): Promise<ChecklistTemplate | undefined>
  saveTemplate(template: ChecklistTemplate): Promise<void>
  /** 주어진 객실들의 예약, 입실 시각순 */
  listReservations(roomIds: readonly string[]): Promise<Reservation[]>
  /** 조건을 모두 만족하는 작업, id순 */
  listTasks(filter?: TaskFilter): Promise<CleaningTask[]>
  getTask(taskId: string): Promise<CleaningTask | undefined>
  saveTask(task: CleaningTask): Promise<void>
  /** 새 사진을 저장하고 id를 돌려준다 */
  savePhoto(blob: Blob): Promise<string>
  getPhoto(photoId: string): Promise<StoredPhoto | undefined>
  /** 모든 데이터를 지우고 시드로 채운다 (데모 초기화) */
  replaceAll(seed: SeedData): Promise<void>
  /** 마지막 replaceAll의 seededAt. 한 번도 채우지 않았으면 undefined */
  getSeededAt(): Promise<string | undefined>
}

// 구현체가 같은 순서를 쓰도록 정렬 기준을 한곳에 둔다
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'ko', { numeric: true })
export const byCheckIn = (a: Reservation, b: Reservation) => a.checkIn.localeCompare(b.checkIn) || a.id.localeCompare(b.id)
export const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function matchesTask(task: CleaningTask, filter: TaskFilter = {}): boolean {
  return (
    (filter.roomId === undefined || task.roomId === filter.roomId) &&
    (filter.workerId === undefined || task.workerId === filter.workerId) &&
    (filter.status === undefined || task.status === filter.status)
  )
}

export function newPhotoId(): string {
  return `photo-${crypto.randomUUID()}`
}
