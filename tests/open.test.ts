// 저장소 열기: 처음 데이터 넣기와, 브라우저 저장소를 쓸 수 없을 때 메모리로 대신하기.

import assert from 'node:assert/strict'
import { beforeEach, describe, it, mock } from 'node:test'
import type { IndexedDbRepository } from '../src/data/indexedDb.ts'
import { createMemoryRepository } from '../src/data/memory.ts'
import { openRepository } from '../src/data/open.ts'
import { DEMO_BRANCH_ID, buildSeed } from '../src/data/seed.ts'

const NOW = new Date('2026-12-12T04:43:00.000Z')
const clock = () => NOW

/** IndexedDB 대신 메모리 저장소에 close를 붙인 가짜 */
function fakePersistent(overrides: Partial<IndexedDbRepository> = {}) {
  const closed = { count: 0 }
  const repo: IndexedDbRepository = { ...createMemoryRepository(), close: () => void closed.count++, ...overrides }
  return { repo, closed }
}

describe('openRepository', () => {
  beforeEach(() => mock.method(console, 'error', () => {})) // 대체 경로가 남기는 콘솔 오류는 테스트 출력에서 숨긴다

  it('비어 있으면 데모 데이터를 넣고 브라우저 저장소를 쓴다', async () => {
    const { repo, closed } = fakePersistent()
    const opened = await openRepository(clock, async () => repo)
    assert.equal(opened.persistent, true)
    assert.equal(opened.repo, repo)
    assert.equal((await opened.repo.listRooms(DEMO_BRANCH_ID)).length, 16)
    opened.close()
    assert.equal(closed.count, 1)
  })

  it('이미 데이터가 있으면 다시 넣지 않는다 (매니저 결정 유지)', async () => {
    const { repo } = fakePersistent()
    await repo.replaceAll(buildSeed(new Date('2026-12-11T00:00:00.000Z')))
    const before = await repo.getSeededAt()
    await openRepository(clock, async () => repo)
    assert.equal(await repo.getSeededAt(), before)
  })

  it('열지 못하면 메모리로 대신하고, 데모 데이터는 그대로 보인다', async () => {
    const opened = await openRepository(clock, async () => {
      throw new Error('blocked')
    })
    assert.equal(opened.persistent, false)
    assert.equal((await opened.repo.listRooms(DEMO_BRANCH_ID)).length, 16)
    assert.doesNotThrow(() => opened.close())
  })

  it('열었지만 데이터를 넣다 실패하면 연결을 닫고 메모리로 대신한다', async () => {
    const { repo, closed } = fakePersistent({
      replaceAll: async () => {
        throw new Error('QuotaExceededError')
      },
    })
    const opened = await openRepository(clock, async () => repo)
    assert.equal(opened.persistent, false)
    assert.notEqual(opened.repo, repo)
    assert.equal(closed.count, 1)
    assert.equal(await opened.repo.getSeededAt(), buildSeed(NOW).seededAt)
  })
})
