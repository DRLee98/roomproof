// 앱이 쓸 저장소를 연다. 브라우저 IndexedDB가 기본이고, 열거나 처음 데이터를 넣다 실패하면 메모리로 대신한다.
// 저장소가 비어 있으면 데모 데이터를 넣는다. React 밖에 두어 실패 경로를 node 테스트로 확인한다.

import { openIndexedDbRepository, type IndexedDbRepository } from './indexedDb.ts'
import { createMemoryRepository } from './memory.ts'
import type { Repository } from './repository.ts'
import { buildSeed } from './seed.ts'

export interface OpenedRepository {
  repo: Repository
  persistent: boolean // false: 메모리로 대신함(새로고침하면 처음으로)
  close(): void
}

export async function openRepository(
  now: () => Date = () => new Date(),
  openPersistent: () => Promise<IndexedDbRepository> = () => openIndexedDbRepository(),
): Promise<OpenedRepository> {
  let opened: IndexedDbRepository | undefined
  try {
    opened = await openPersistent()
    if (!(await opened.getSeededAt())) await opened.replaceAll(buildSeed(now()))
    const db = opened
    return { repo: db, persistent: true, close: () => db.close() }
  } catch (error) {
    console.error('브라우저 저장소를 쓸 수 없어 메모리로 대신합니다', error)
    opened?.close()
    return { repo: createMemoryRepository(buildSeed(now())), persistent: false, close: () => {} }
  }
}
