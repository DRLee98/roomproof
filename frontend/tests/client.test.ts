// REST 클라이언트: 거절 코드, 연결 실패, 응답이 오지 않을 때 시간 초과.

import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError, api, request } from '../src/api/client.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof ApiError, `ApiError가 아님: ${error}`)
    return error
  }
  assert.fail('거절되지 않음')
}

describe('request', () => {
  it('성공하면 JSON 본문', async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ type: 'reset', seq: 3 }), { status: 200 })
    assert.deepEqual(await request('/api/x'), { type: 'reset', seq: 3 })
  })
  it('서버 거절은 상태와 code를 담는다', async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'not-assigned', detail: 'not-assigned' }), { status: 409 })
    const e = await rejection(request('/api/x'))
    assert.deepEqual([e.status, e.code], [409, 'not-assigned'])
  })
  it('본문이 JSON이 아닌 오류(프록시 502 등)는 http-상태', async () => {
    globalThis.fetch = async () => new Response('<html>Bad Gateway</html>', { status: 502 })
    assert.equal((await rejection(request('/api/x'))).code, 'http-502')
  })
  it('연결이 안 되면 network', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed')
    }
    assert.equal((await rejection(request('/api/x'))).code, 'network')
  })
  it('응답이 오지 않으면 정해진 시간 뒤 timeout으로 끝난다 (멈춘 채 남지 않음)', { timeout: 1500 }, async () => {
    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
    // Node의 AbortSignal.timeout 타이머는 이벤트 루프를 붙잡지 않아(unref) 기다리는 동안 따로 붙잡아 둔다. 브라우저와는 무관
    const keepAlive = setTimeout(() => {}, 2000)
    const started = Date.now()
    const e = await rejection(request('/api/x', undefined, 50))
    clearTimeout(keepAlive)
    assert.equal(e.code, 'timeout')
    assert.ok(Date.now() - started < 1000)
  })
})

describe('api.redo', () => {
  it('다시 할 항목을 함께 보낸다', async () => {
    let sent: unknown
    globalThis.fetch = async (_url, init) => {
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ type: 'room', seq: 1 }), { status: 200 })
    }
    await api.redo('t-1', 'dust', ['bath'])
    assert.deepEqual(sent, { reason: 'dust', itemIds: ['bath'] })
  })
})

describe('api.markGuideSent', () => {
  it('예약 주소로 POST를 보낸다', async () => {
    let called: { url: string; method?: string } | undefined
    globalThis.fetch = async (url, init) => {
      called = { url: String(url), method: init?.method }
      return new Response(JSON.stringify({ type: 'room', seq: 1 }), { status: 200 })
    }
    await api.markGuideSent('res-304-next')
    assert.deepEqual(called, { url: '/api/reservations/res-304-next/guide-sent', method: 'POST' })
  })
})
