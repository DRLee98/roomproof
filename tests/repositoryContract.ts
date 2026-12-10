// 저장소 계약: 메모리·IndexedDB 구현이 똑같이 지켜야 할 동작.
// node:assert 없이 작성해 Node(메모리)와 브라우저(실제 IndexedDB)에서 같은 코드로 돌린다.

import type { Repository } from '../src/data/repository.ts'
import { DEMO_BRANCH_ID, buildSeed } from '../src/data/seed.ts'

export type MakeRepository = () => Promise<Repository>
export interface ContractCase {
  name: string
  run(make: MakeRepository): Promise<void>
}

const SEED_NOW = new Date('2026-12-12T04:43:00.000Z') // KST 13:43

/** 키 순서와 무관한 비교용 문자열 */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  )
}
function equal(actual: unknown, expected: unknown, message: string): void {
  const a = canonical(actual)
  const e = canonical(expected)
  if (a !== e) throw new Error(`${message}\n  실제: ${a}\n  기대: ${e}`)
}
function ok(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

async function seeded(make: MakeRepository) {
  const repo = await make()
  const seed = buildSeed(SEED_NOW)
  await repo.replaceAll(seed)
  return { repo, seed }
}

export const repositoryContract: ContractCase[] = [
  {
    name: '빈 저장소는 빈 목록과 undefined를 돌려준다',
    async run(make) {
      const repo = await make()
      equal(await repo.listRooms(DEMO_BRANCH_ID), [], 'listRooms')
      equal(await repo.listTasks(), [], 'listTasks')
      equal(await repo.listReservations(['r-201']), [], 'listReservations')
      ok((await repo.getSeededAt()) === undefined, 'getSeededAt')
      ok((await repo.getTask('t-201')) === undefined, 'getTask')
      ok((await repo.getPhoto('ref-bed')) === undefined, 'getPhoto')
      ok((await repo.getTemplate('studio')) === undefined, 'getTemplate')
    },
  },
  {
    name: '시드를 넣으면 객실은 호실 이름순, 다른 지점은 비어 있다',
    async run(make) {
      const { repo, seed } = await seeded(make)
      equal(await repo.getSeededAt(), seed.seededAt, 'seededAt')
      const names = (await repo.listRooms(DEMO_BRANCH_ID)).map((r) => r.name)
      equal(names, ['201', '202', '203', '204', '301', '302', '303', '304', '401', '402', '403', '404', '501', '502', '503', '504'], '호실 순서')
      equal(await repo.listRooms('b-other'), [], '다른 지점')
      equal(await repo.getRoom('r-402'), seed.rooms.find((r) => r.id === 'r-402'), 'getRoom')
      equal((await repo.listWorkers(DEMO_BRANCH_ID)).length, 3, '작업자 수')
    },
  },
  {
    name: '객실 id 순서와 달라도 호실 이름을 숫자로 읽어 정렬한다 (9 < 10 < 100)',
    async run(make) {
      const repo = await make()
      const seed = buildSeed(SEED_NOW)
      const rooms = [
        { id: 'r-a', branchId: DEMO_BRANCH_ID, name: '100', type: 'studio' as const },
        { id: 'r-b', branchId: DEMO_BRANCH_ID, name: '9', type: 'studio' as const },
        { id: 'r-c', branchId: DEMO_BRANCH_ID, name: '10', type: 'studio' as const },
      ]
      await repo.replaceAll({ ...seed, rooms, tasks: [], reservations: [] })
      equal((await repo.listRooms(DEMO_BRANCH_ID)).map((r) => r.name), ['9', '10', '100'], '이름순')
    },
  },
  {
    name: '예약은 요청한 객실 것만 입실 시각순으로',
    async run(make) {
      const { repo } = await seeded(make)
      const list = await repo.listReservations(['r-402', 'r-203', 'r-402'])
      ok(list.length > 0 && list.every((r) => r.roomId === 'r-402' || r.roomId === 'r-203'), '다른 객실 예약이 섞임')
      equal(new Set(list.map((r) => r.id)).size, list.length, '중복 없음')
      equal(list.map((r) => r.checkIn), [...list.map((r) => r.checkIn)].sort(), '입실 시각순')
      equal(await repo.listReservations([]), [], '빈 요청')
    },
  },
  {
    name: '작업 조건 거르기: 객실, 작업자, 상태, 여러 조건, 조건 없음',
    async run(make) {
      const { repo, seed } = await seeded(make)
      const ids = async (filter?: Parameters<Repository['listTasks']>[0]) => (await repo.listTasks(filter)).map((t) => t.id)
      const expect = (pred: (t: (typeof seed.tasks)[number]) => boolean) => seed.tasks.filter(pred).map((t) => t.id).sort()
      equal(await ids(), expect(() => true), '조건 없음 = 전체, id순')
      equal(await ids({ roomId: 'r-203' }), ['t-203'], '객실')
      equal(await ids({ workerId: 'w-linh' }), expect((t) => t.workerId === 'w-linh'), '작업자')
      equal(await ids({ status: 'submitted' }), expect((t) => t.status === 'submitted'), '상태')
      equal(await ids({ workerId: 'w-linh', status: 'submitted' }), expect((t) => t.workerId === 'w-linh' && t.status === 'submitted'), '작업자 + 상태')
      equal(await ids({ roomId: 'r-203', status: 'approved' }), [], '맞는 것 없음')
    },
  },
  {
    name: '작업 저장은 덮어쓰고, 상태 거르기에도 바로 반영된다',
    async run(make) {
      const { repo } = await seeded(make)
      const task = (await repo.getTask('t-302'))!
      await repo.saveTask({ ...task, status: 'approved' })
      equal((await repo.getTask('t-302'))?.status, 'approved', 'getTask')
      ok(!(await repo.listTasks({ status: 'submitted' })).some((t) => t.id === 't-302'), '이전 상태 목록에서 빠짐')
      ok((await repo.listTasks({ status: 'approved' })).some((t) => t.id === 't-302'), '새 상태 목록에 들어감')
      await repo.saveTask({ id: 't-new', roomId: 'r-202', workerId: 'w-hana', status: 'assigned', evidence: [] })
      equal((await repo.listTasks({ roomId: 'r-202' })).map((t) => t.id), ['t-new'], '새 작업 추가')
    },
  },
  {
    name: '고정된 점검표와 증빙이 저장 후에도 그대로',
    async run(make) {
      const { repo, seed } = await seeded(make)
      equal(await repo.getTask('t-403'), seed.tasks.find((t) => t.id === 't-403'), 't-403 전체')
      equal((await repo.getTask('t-403'))?.checklist?.version, 1, '점검표 버전')
    },
  },
  {
    name: '돌려받은 객체를 고쳐도 저장된 값은 바뀌지 않는다',
    async run(make) {
      const { repo } = await seeded(make)
      const task = (await repo.getTask('t-203'))!
      task.status = 'approved'
      task.evidence.push({ itemId: 'bath', photoId: 'x', capturedAt: SEED_NOW.toISOString(), capturedVia: 'live' })
      const again = (await repo.getTask('t-203'))!
      equal([again.status, again.evidence.length], ['in_progress', 1], '저장 값 유지')
      const rooms = await repo.listRooms(DEMO_BRANCH_ID)
      rooms[0].name = 'changed'
      equal((await repo.listRooms(DEMO_BRANCH_ID))[0].name, '201', '목록도 복사본')
    },
  },
  {
    name: '사진: 찍은 사진은 Blob 그대로, 시드 사진은 주소로',
    async run(make) {
      const { repo } = await seeded(make)
      const blob = new Blob(['fake-jpeg-bytes'], { type: 'image/jpeg' })
      const id1 = await repo.savePhoto(blob)
      const id2 = await repo.savePhoto(blob)
      ok(id1 !== id2, '사진 id는 매번 새로')
      const photo = await repo.getPhoto(id1)
      ok(photo?.kind === 'blob', 'blob 사진')
      if (photo?.kind === 'blob') {
        equal([photo.blob.type, await photo.blob.text()], ['image/jpeg', 'fake-jpeg-bytes'], 'Blob 내용')
      }
      equal(await repo.getPhoto('ref-bed'), { id: 'ref-bed', kind: 'url', url: '/seed/bed-ref.svg' }, '시드 사진')
    },
  },
  {
    name: '점검표 저장은 객실 유형별로 바꿔 끼운다',
    async run(make) {
      const { repo } = await seeded(make)
      const studio = (await repo.getTemplate('studio'))!
      await repo.saveTemplate({ ...studio, version: 2, items: studio.items.slice(0, 3) })
      equal([(await repo.getTemplate('studio'))?.version, (await repo.getTemplate('studio'))?.items.length], [2, 3], '새 버전')
      equal((await repo.getTemplate('twin'))?.version, 1, '다른 유형은 그대로')
    },
  },
  {
    name: '시드를 다시 넣으면 이전 데이터(찍은 사진 포함)를 모두 지운다',
    async run(make) {
      const { repo, seed } = await seeded(make)
      const photoId = await repo.savePhoto(new Blob(['x']))
      await repo.saveTask({ id: 't-extra', roomId: 'r-202', workerId: 'w-hana', status: 'assigned', evidence: [] })
      const smaller = { ...seed, seededAt: '2026-12-13T00:00:00.000Z', rooms: seed.rooms.slice(0, 2), tasks: [], reservations: [] }
      await repo.replaceAll(smaller)
      equal((await repo.listRooms(DEMO_BRANCH_ID)).length, 2, '객실')
      equal(await repo.listTasks(), [], '작업')
      ok((await repo.getPhoto(photoId)) === undefined, '찍은 사진 삭제')
      equal(await repo.getSeededAt(), '2026-12-13T00:00:00.000Z', 'seededAt')
    },
  },
]
