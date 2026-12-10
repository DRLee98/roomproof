'use client'
// 매니저 화면 조각: 저장된 사진, 소요 시간 막대, 목록 한 줄.

import { useEffect, useState } from 'react'
import type { RuleConfig } from '../../domain/config.ts'
import type { Severity } from '../../domain/types.ts'
import type { Repository } from '../../data/repository.ts'
import { formatDuration, t } from '../../i18n/index.ts'

const L = 'ko' as const

/** 저장소의 사진을 화면에 그린다. 현장 사진(Blob)은 객체 URL을 만들고 화면에서 빠질 때 돌려준다 */
export function StoredImage({ repo, photoId, alt }: { repo: Repository; photoId: string; alt: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let cancelled = false
    let objectUrl: string | undefined
    void repo.getPhoto(photoId).then((photo) => {
      if (cancelled || !photo) return
      if (photo.kind === 'blob') {
        objectUrl = URL.createObjectURL(photo.blob)
        setSrc(objectUrl)
      } else {
        setSrc(photo.url)
      }
    })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [repo, photoId])
  // eslint-disable-next-line @next/next/no-img-element -- 객체 URL과 로컬 SVG라 이미지 최적화가 필요 없다
  return src ? <img className="rp-ph__img" src={src} alt={alt} /> : null
}

/** 기준 대비 소요 시간. 빠름 구간(기준×tooFastRatio 미만)과 느림 구간(×tooSlowRatio 초과)을 바탕에 깐다 */
export function DurationBar({ minutes, baseline, config }: { minutes: number; baseline: number; config: RuleConfig }) {
  const max = Math.max(baseline * config.tooSlowRatio * 1.15, minutes * 1.05)
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`
  const ratio = minutes / baseline
  const verdict = ratio < config.tooFastRatio ? 'fast' : ratio > config.tooSlowRatio ? 'slow' : 'ok'
  const label = verdict === 'fast' ? t(L, 'rule.too-fast') : verdict === 'slow' ? t(L, 'rule.too-slow') : t(L, 'manager.withinBaseline')
  return (
    <div className={`rp-dur rp-dur--${verdict}`}>
      <div className="rp-dur__top">
        <span className="rp-dur__value">{formatDuration(L, minutes)}</span>
        <span className="rp-dur__base">{t(L, 'manager.baseline', { baseline })}</span>
        <span className={`rp-badge rp-badge--${verdict === 'fast' ? 'warn' : verdict === 'ok' ? 'positive' : 'neutral'} rp-dur__verdict`}>{label}</span>
      </div>
      <div className="rp-dur__track" role="img" aria-label={`${formatDuration(L, minutes)}, ${t(L, 'manager.baseline', { baseline })}`}>
        <span className="rp-dur__zone rp-dur__zone--fast" style={{ width: pct(baseline * config.tooFastRatio) }} />
        <span className="rp-dur__zone rp-dur__zone--slow" style={{ left: pct(baseline * config.tooSlowRatio) }} />
        <span className="rp-dur__fill" style={{ width: pct(minutes) }} />
        <span className="rp-dur__tick" style={{ left: pct(baseline) }} />
      </div>
    </div>
  )
}

export interface ListRowProps {
  severity?: Severity
  room: string
  title: string
  detail: string
  time?: string
  current: boolean
  onSelect(): void
  calmDotClass: string
}

/** 목록 한 줄: 심각도 점, 호실, 제목, 내용, 오른쪽 시각 */
export function ListRow({ severity, room, title, detail, time, current, onSelect, calmDotClass }: ListRowProps) {
  return (
    <button type="button" className={`rp-finding${severity ? ` rp-finding--${severity}` : ''}`} aria-current={current} onClick={onSelect}>
      <span className={severity ? 'rp-finding__dot' : calmDotClass} aria-hidden="true" />
      <span className="rp-finding__room">{room}</span>
      <span className="rp-finding__text">
        <span className="rp-finding__title">
          {severity && <span className="visually-hidden">{t(L, `severity.${severity}`)} · </span>}
          {title}
        </span>
        <span className="rp-finding__detail">{detail}</span>
      </span>
      {time && <span className="rp-finding__time">{time}</span>}
    </button>
  )
}
