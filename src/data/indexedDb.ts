// IndexedDB 저장소. 서버 없이 브라우저 하나에 데이터와 사진(Blob)을 남긴다(데모용).
// 라이브러리 없이 표준 API만 쓴다. 정렬·필터 규칙은 메모리 저장소와 같고, 같은 계약 테스트로 확인한다.

import type { ChecklistTemplate, CleaningTask, Reservation, Room, RoomType, Worker } from '../domain/types.ts'
import { byCheckIn, byId, byName, matchesTask, newPhotoId, type Repository, type StoredPhoto } from './repository.ts'

export const DB_NAME = 'roomproof'
const DB_VERSION = 1

const STORE = {
  rooms: 'rooms',
  workers: 'workers',
  templates: 'templates',
  reservations: 'reservations',
  tasks: 'tasks',
  photos: 'photos',
  meta: 'meta',
} as const
type StoreName = (typeof STORE)[keyof typeof STORE]
const ALL_STORES = Object.values(STORE)
const SEEDED_AT = 'seededAt'

export type IndexedDbRepository = Repository & { close(): void }

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** 트랜잭션이 끝까지 반영됐을 때 끝난다. 중간에 실패하면 전부 되돌려지고 오류로 끝난다 */
function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

function upgrade(db: IDBDatabase): void {
  const create = (name: StoreName, keyPath: string | null, indexes: string[] = []) => {
    if (db.objectStoreNames.contains(name)) return
    const store = keyPath ? db.createObjectStore(name, { keyPath }) : db.createObjectStore(name)
    for (const index of indexes) store.createIndex(index, index)
  }
  create(STORE.rooms, 'id', ['branchId'])
  create(STORE.workers, 'id', ['branchId'])
  create(STORE.templates, 'roomType')
  create(STORE.reservations, 'id', ['roomId'])
  create(STORE.tasks, 'id', ['roomId', 'workerId', 'status'])
  create(STORE.photos, 'id')
  create(STORE.meta, null)
}

function openDb(name: string, factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION)
    req.onupgradeneeded = () => upgrade(req.result)
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => db.close() // 다른 탭이 새 버전을 열면 막지 않고 물러난다
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('IndexedDB가 다른 탭에 막혀 열 수 없습니다. 다른 탭을 닫고 다시 여세요'))
  })
}

export async function openIndexedDbRepository(name: string = DB_NAME, factory: IDBFactory = globalThis.indexedDB): Promise<IndexedDbRepository> {
  if (!factory) throw new Error('이 환경에는 IndexedDB가 없습니다')
  const db = await openDb(name, factory)

  /** 저장소 하나를 읽기 전용으로 열어 요청 하나의 결과를 받는다 */
  async function read<T>(store: StoreName, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return request(run(db.transaction(store, 'readonly').objectStore(store)))
  }
  async function write(store: StoreName, value: unknown, key?: IDBValidKey): Promise<void> {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value, key)
    await finished(tx)
  }

  return {
    async listRooms(branchId) {
      const rooms = await read<Room[]>(STORE.rooms, (s) => s.index('branchId').getAll(branchId))
      return rooms.sort(byName)
    },
    getRoom: (roomId) => read<Room | undefined>(STORE.rooms, (s) => s.get(roomId)),
    async listWorkers(branchId) {
      const workers = await read<Worker[]>(STORE.workers, (s) => s.index('branchId').getAll(branchId))
      return workers.sort(byName)
    },
    getTemplate: (type: RoomType) => read<ChecklistTemplate | undefined>(STORE.templates, (s) => s.get(type)),
    saveTemplate: (template) => write(STORE.templates, template),
    async listReservations(roomIds) {
      if (roomIds.length === 0) return []
      const index = db.transaction(STORE.reservations, 'readonly').objectStore(STORE.reservations).index('roomId')
      const groups = await Promise.all([...new Set(roomIds)].map((id) => request<Reservation[]>(index.getAll(id))))
      return groups.flat().sort(byCheckIn)
    },
    async listTasks(filter = {}) {
      // 가장 좁힐 수 있는 색인 하나로 읽고 나머지 조건은 메모리에서 거른다
      const tasks = await read<CleaningTask[]>(STORE.tasks, (s) => {
        if (filter.roomId !== undefined) return s.index('roomId').getAll(filter.roomId)
        if (filter.workerId !== undefined) return s.index('workerId').getAll(filter.workerId)
        if (filter.status !== undefined) return s.index('status').getAll(filter.status)
        return s.getAll()
      })
      return tasks.filter((t) => matchesTask(t, filter)).sort(byId)
    },
    getTask: (taskId) => read<CleaningTask | undefined>(STORE.tasks, (s) => s.get(taskId)),
    saveTask: (task) => write(STORE.tasks, task),
    async savePhoto(blob) {
      const id = newPhotoId()
      await write(STORE.photos, { id, kind: 'blob', blob } satisfies StoredPhoto)
      return id
    },
    getPhoto: (photoId) => read<StoredPhoto | undefined>(STORE.photos, (s) => s.get(photoId)),
    async replaceAll(seed) {
      // 한 트랜잭션: 중간에 실패하면 지우기까지 모두 되돌려져 반쯤 채워진 상태가 남지 않는다
      const tx = db.transaction(ALL_STORES, 'readwrite')
      for (const name of ALL_STORES) tx.objectStore(name).clear()
      const put = (name: StoreName, values: unknown[]) => values.forEach((v) => tx.objectStore(name).put(v))
      put(STORE.rooms, seed.rooms)
      put(STORE.workers, seed.workers)
      put(STORE.templates, seed.templates)
      put(STORE.reservations, seed.reservations)
      put(STORE.tasks, seed.tasks)
      put(STORE.photos, seed.photos)
      tx.objectStore(STORE.meta).put(seed.seededAt, SEEDED_AT)
      await finished(tx)
    },
    getSeededAt: () => read<string | undefined>(STORE.meta, (s) => s.get(SEEDED_AT)),
    close: () => db.close(),
  }
}
