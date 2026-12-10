'use client'
// 앱 시작 지점에서 저장소를 한 번 열어 화면들에 나눠 준다. 여는 방법과 실패 시 대체는 data/open.ts.
// 화면은 구현체를 모르고 Repository 인터페이스만 쓴다.

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { openRepository } from '../data/open.ts'
import type { Repository } from '../data/repository.ts'

export type RepositoryState =
  | { status: 'loading' }
  | { status: 'ready'; repo: Repository; persistent: boolean } // persistent=false: 메모리로 대신함

const RepositoryContext = createContext<RepositoryState>({ status: 'loading' })

export function RepositoryProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RepositoryState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    let close: (() => void) | undefined
    void openRepository().then((opened) => {
      if (cancelled) return opened.close()
      close = opened.close
      setState({ status: 'ready', repo: opened.repo, persistent: opened.persistent })
    })
    return () => {
      cancelled = true
      close?.()
    }
  }, [])

  return <RepositoryContext.Provider value={state}>{children}</RepositoryContext.Provider>
}

export function useRepository(): RepositoryState {
  return useContext(RepositoryContext)
}
