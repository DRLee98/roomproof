// 앱 뼈대: 글꼴, 디자인 토큰. 데이터는 화면마다 웹소켓으로 받는다(live/useLiveBoard.ts).

import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import type { ReactNode } from 'react'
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
      <body>{children}</body>
    </html>
  )
}
