// 매니저 화면이 한 번에 읽는 데이터 묶음.

import type { ChecklistTemplate, CleaningTask, Reservation, Room, Worker } from '../../domain/types.ts'
import { ROOM_TYPES } from '../../domain/types.ts'
import type { Repository } from '../../data/repository.ts'

export interface ManagerSnapshot {
  rooms: Room[]
  reservations: Reservation[]
  tasks: CleaningTask[]
  templates: ChecklistTemplate[]
  workers: Worker[]
  seededAt?: string
}

export async function loadSnapshot(repo: Repository, branchId: string): Promise<ManagerSnapshot> {
  const rooms = await repo.listRooms(branchId)
  const roomIds = new Set(rooms.map((r) => r.id))
  const [reservations, allTasks, templates, workers, seededAt] = await Promise.all([
    repo.listReservations([...roomIds]),
    repo.listTasks(),
    Promise.all(ROOM_TYPES.map((type) => repo.getTemplate(type))),
    repo.listWorkers(branchId),
    repo.getSeededAt(),
  ])
  return {
    rooms,
    reservations,
    tasks: allTasks.filter((t) => roomIds.has(t.roomId)),
    templates: templates.filter((t): t is ChecklistTemplate => t !== undefined),
    workers,
    seededAt,
  }
}
