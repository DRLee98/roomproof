// 메모리 저장소. 테스트와 서버 렌더링(브라우저 저장소가 없는 곳)에서 쓴다.
// 읽고 쓸 때 복사해서, 화면이 받은 객체를 고쳐도 저장된 값이 바뀌지 않게 한다(IndexedDB와 같은 동작).

import type { ChecklistTemplate, CleaningTask, Reservation, Room, RoomType, Worker } from '../domain/types.ts'
import { byCheckIn, byId, byName, matchesTask, newPhotoId, type Repository, type SeedData, type StoredPhoto } from './repository.ts'

const copy = <T>(value: T): T => structuredClone(value)

export function createMemoryRepository(seed?: SeedData): Repository {
  let rooms = new Map<string, Room>()
  let workers = new Map<string, Worker>()
  let templates = new Map<RoomType, ChecklistTemplate>()
  let reservations = new Map<string, Reservation>()
  let tasks = new Map<string, CleaningTask>()
  let photos = new Map<string, StoredPhoto>() // Blob은 바뀌지 않는 값이라 복사하지 않는다
  let seededAt: string | undefined

  function load(data: SeedData): void {
    rooms = new Map(data.rooms.map((r) => [r.id, copy(r)]))
    workers = new Map(data.workers.map((w) => [w.id, copy(w)]))
    templates = new Map(data.templates.map((t) => [t.roomType, copy(t)]))
    reservations = new Map(data.reservations.map((r) => [r.id, copy(r)]))
    tasks = new Map(data.tasks.map((t) => [t.id, copy(t)]))
    photos = new Map(data.photos.map((p) => [p.id, { ...p }]))
    seededAt = data.seededAt
  }
  if (seed) load(seed)

  return {
    async listRooms(branchId) {
      return [...rooms.values()].filter((r) => r.branchId === branchId).sort(byName).map(copy)
    },
    async getRoom(roomId) {
      const room = rooms.get(roomId)
      return room && copy(room)
    },
    async listWorkers(branchId) {
      return [...workers.values()].filter((w) => w.branchId === branchId).sort(byName).map(copy)
    },
    async getTemplate(type) {
      const template = templates.get(type)
      return template && copy(template)
    },
    async saveTemplate(template) {
      templates.set(template.roomType, copy(template))
    },
    async listReservations(roomIds) {
      const wanted = new Set(roomIds)
      return [...reservations.values()].filter((r) => wanted.has(r.roomId)).sort(byCheckIn).map(copy)
    },
    async listTasks(filter) {
      return [...tasks.values()].filter((t) => matchesTask(t, filter)).sort(byId).map(copy)
    },
    async getTask(taskId) {
      const task = tasks.get(taskId)
      return task && copy(task)
    },
    async saveTask(task) {
      tasks.set(task.id, copy(task))
    },
    async savePhoto(blob) {
      const id = newPhotoId()
      photos.set(id, { id, kind: 'blob', blob })
      return id
    },
    async getPhoto(photoId) {
      const photo = photos.get(photoId)
      return photo && { ...photo }
    },
    async replaceAll(data) {
      load(data)
    },
    async getSeededAt() {
      return seededAt
    },
  }
}
