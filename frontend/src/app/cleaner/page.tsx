// 청소자 화면 (휴대폰). 화면 안 이동은 ?room= 로만 하므로 useSearchParams를 쓰는 CleanerApp을 Suspense로 감싼다.

import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { CleanerApp } from '../../features/cleaner/CleanerApp.tsx'

export const metadata: Metadata = { title: '청소 · roomproof' }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default function CleanerPage() {
  return (
    <Suspense>
      <CleanerApp />
    </Suspense>
  )
}
