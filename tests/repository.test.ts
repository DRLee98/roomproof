// 저장소 계약 테스트. Node에는 IndexedDB가 없어 메모리 구현만 돌리고,
// IndexedDB 구현은 같은 계약을 브라우저에서 돌려 확인한다(docs/ARCHITECTURE.md 검증 방식).

import { describe, it } from 'node:test'
import { createMemoryRepository } from '../src/data/memory.ts'
import { openIndexedDbRepository } from '../src/data/indexedDb.ts'
import { repositoryContract } from './repositoryContract.ts'

describe('저장소 계약: 메모리', () => {
  for (const c of repositoryContract) {
    it(c.name, () => c.run(async () => createMemoryRepository()))
  }
})

const hasIndexedDb = typeof globalThis.indexedDB !== 'undefined'
describe('저장소 계약: IndexedDB', { skip: hasIndexedDb ? false : 'Node에는 IndexedDB가 없음, 브라우저에서 확인' }, () => {
  let n = 0
  for (const c of repositoryContract) {
    it(c.name, () => c.run(() => openIndexedDbRepository(`roomproof-test-${Date.now()}-${n++}`)))
  }
})
