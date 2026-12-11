// 첫 화면: 데모 화면 고르기.

import Link from 'next/link'

export default function Home() {
  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: '64px 24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h1 className="title-xl" style={{ margin: 0 }}>roomproof</h1>
        <p className="body-md" style={{ margin: 0, color: 'var(--text-secondary)' }}>
          무인 숙소에서 손님이 문 앞에 서기 전에 막아야 할 객실을 먼저 보여 주는 입실 전 예외 관제 데모예요. 매니저와 청소자 화면이 같은 서버에 실시간으로 붙어 있어서 한쪽에서 바꾼 것이 다른 쪽에 바로 보여요.
        </p>
      </div>
      <nav aria-label="데모 화면" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Link href="/manager" className="rp-btn rp-btn--primary rp-btn--md">매니저 · 오늘 입실 관제</Link>
        <span className="rp-btn rp-btn--secondary rp-btn--md" aria-disabled="true" style={{ color: 'var(--text-disabled)', cursor: 'default' }}>청소자 화면 (준비 중)</span>
      </nav>
    </main>
  )
}
