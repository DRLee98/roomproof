// QR/NFC URL 생성·해석 테스트.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildRoomUrl, parseRoomToken } from '../src/domain/roomToken.ts'

describe('roomToken', () => {
  it('생성한 URL을 그대로 해석 (QR, NFC)', () => {
    for (const source of ['qr', 'nfc'] as const) {
      const url = buildRoomUrl('https://roomproof.example', 'r-101', source)
      assert.deepEqual(parseRoomToken(url), { roomId: 'r-101', source })
    }
  })
  it('src가 없으면 qr로 본다', () => {
    assert.deepEqual(parseRoomToken('https://x.test/scan?room=r-1'), { roomId: 'r-1', source: 'qr' })
  })
  it('형식이 다르면 null', () => {
    assert.equal(parseRoomToken('not a url'), null)
    assert.equal(parseRoomToken('https://x.test/other?room=r-1'), null)
    assert.equal(parseRoomToken('https://x.test/scan'), null)
    assert.equal(parseRoomToken('https://x.test/scan?room=../../etc'), null)
  })
})
