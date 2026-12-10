// 매니저 화면 라우트. 화면은 features/manager에 있다.

import type { Metadata } from 'next'
import { ManagerApp } from '../../features/manager/ManagerApp.tsx'

export const metadata: Metadata = { title: '오늘 입실 관제 · roomproof' }

export default function ManagerPage() {
  return <ManagerApp />
}
