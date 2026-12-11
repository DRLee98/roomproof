'use client'
// 사진. 다 받은 뒤에 부드럽게 나타나 빈칸에서 그림으로 툭 바뀌지 않게 한다.

import { useState } from 'react'

export function Photo({ src, alt }: { src?: string; alt: string }) {
  const [loaded, setLoaded] = useState(false)
  if (!src) return null
  // eslint-disable-next-line @next/next/no-img-element -- 서버가 준 주소를 그대로 쓴다(시드 SVG, 올린 사진)
  return <img className="rp-ph__img" data-loaded={loaded} src={src} alt={alt} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
}
