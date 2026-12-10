// 앱 뼈대: 글꼴, 디자인 토큰, 저장소. 화면 언어는 매니저 화면 기준 한국어.

import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import type { ReactNode } from 'react'
import { RepositoryProvider } from '../features/RepositoryProvider.tsx'
import '../ui/rp.css'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  title: 'roomproof',
  description: '무인 숙소 입실 전 예외 관제 데모',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className={inter.variable}>
      <body>
        <RepositoryProvider>{children}</RepositoryProvider>
      </body>
    </html>
  )
}
