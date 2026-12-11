'use client'
// 지점 보드를 웹소켓(STOMP)으로 받아 계속 최신으로 유지하는 훅. 매니저와 청소자 화면이 함께 쓴다.
//
// 연결될 때마다(처음과 다시 연결) 이렇게 한다.
//   1) 이벤트 토픽을 구독한다
//   2) 전체 상태를 구독해 한 번 받는다. 서버는 1이 등록된 뒤에 2를 읽으므로 그사이 변경이 빠지지 않는다
//   3) 전체 상태가 오기 전에 온 이벤트는 모아 두었다가 번호 순서 규칙(boardState.ts)으로 얹는다
// 끊긴 동안 놓친 이벤트는 다시 연결할 때 받는 전체 상태가 메운다. 그동안 화면은 마지막 상태를 그대로 보여 준다.

import { Client, type StompSubscription } from '@stomp/stompjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { BoardEvent, BoardSnapshot } from '../api/types.ts'
import { applyBuffered, applyEvent, fromSnapshot, type LiveBoard } from './boardState.ts'

export type Connection = 'connecting' | 'live' | 'reconnecting'

/** 백엔드 웹소켓 주소. 지정이 없으면 화면을 연 호스트의 8080 포트(같은 와이파이의 휴대폰으로 열어도 붙는다) */
function socketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL
  if (configured) return configured
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.hostname}:8080/ws`
}

export interface LiveBoardHandle {
  board?: LiveBoard
  connection: Connection
  /** 쓰기 요청의 응답(이벤트)을 웹소켓 이벤트와 같은 규칙으로 바로 적용한다 */
  receive(event: BoardEvent): void
}

export function useLiveBoard(branchId: string): LiveBoardHandle {
  const [board, setBoard] = useState<LiveBoard>()
  const [connection, setConnection] = useState<Connection>('connecting')
  const boardRef = useRef<LiveBoard | undefined>(undefined)
  const handleRef = useRef<(event: BoardEvent) => void>(() => {})

  useEffect(() => {
    let buffer: BoardEvent[] | null = [] // 전체 상태를 기다리는 동안 온 이벤트. 받은 뒤에는 null
    let snapshotSub: StompSubscription | undefined
    let everConnected = false

    const commit = (next: LiveBoard) => {
      boardRef.current = next
      setBoard(next)
    }

    const client = new Client({
      brokerURL: socketUrl(),
      reconnectDelay: 1500,
      heartbeatIncoming: 10_000,
      heartbeatOutgoing: 10_000,
    })

    const requestSnapshot = () => {
      if (!client.connected) return // 다시 연결되면 onConnect가 받는다
      buffer = []
      snapshotSub?.unsubscribe()
      snapshotSub = client.subscribe(`/app/branches/${branchId}/board`, (message) => {
        snapshotSub = undefined
        const pending = buffer ?? []
        buffer = null
        const next = applyBuffered(fromSnapshot(JSON.parse(message.body) as BoardSnapshot, Date.now()), pending)
        if (next === 'reload') return requestSnapshot()
        commit(next)
      })
    }

    const handle = (event: BoardEvent) => {
      if (buffer) {
        buffer.push(event)
        return
      }
      const current = boardRef.current
      if (!current) return
      const result = applyEvent(current, event)
      if (result.kind === 'applied') commit(result.board)
      else if (result.kind === 'reload') requestSnapshot()
    }
    handleRef.current = handle

    client.onConnect = () => {
      everConnected = true
      setConnection('live')
      client.subscribe(`/topic/branches/${branchId}`, (message) => handle(JSON.parse(message.body) as BoardEvent))
      requestSnapshot()
    }
    client.onWebSocketClose = () => {
      snapshotSub = undefined
      buffer = []
      setConnection(everConnected ? 'reconnecting' : 'connecting')
    }
    client.activate()

    return () => {
      handleRef.current = () => {}
      void client.deactivate()
    }
  }, [branchId])

  const receive = useCallback((event: BoardEvent) => handleRef.current(event), [])
  return { board, connection, receive }
}
