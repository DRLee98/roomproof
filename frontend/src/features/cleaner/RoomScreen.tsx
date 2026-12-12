'use client'
// 청소자 객실 화면: 문 앞 QR로 시작 → 항목마다 기준 사진과 같은 자리에서 찍기 → 보내기.
// 사진은 고르는 즉시 이 기기에서 먼저 보여 주고(올리는 중 표시) 서버 응답이 오면 서버 사진으로 바꾼다.
// 같은 작업에 사진 두 장이 동시에 저장되면 서버의 낙관적 잠금이 하나를 거절하므로, 올리기는 한 줄로 세워 차례로 보낸다.

import { useEffect, useRef, useState } from 'react'
import { api } from '../../api/client.ts'
import type { BoardEvent, CaptureVia, ChecklistItem, Locale, RoomState, ScanSource, Worker } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'
import { arrivalOf, isPassed, minutesUntil, notCheckedOut, photoPairs, type PhotoPair } from '../../lib/rooms.ts'
import { formatClock } from '../../lib/time.ts'
import type { LiveBoard } from '../../live/boardState.ts'
import { Icon } from '../../ui/Icon.tsx'
import { Photo } from '../../ui/Photo.tsx'
import s from './cleaner.module.css'
import { failureText } from './failure.ts'
import { captureVia, shrinkImage } from './photo.ts'
import { checkInText, photoProgress, unsentRoom } from './rooms.ts'

/** 이 기기에서 고른 사진. 서버에 저장되기 전후로 화면에 먼저 보여 준다 */
interface LocalShot {
  round?: string // 찍은 회차(작업 시작 시각). 재청소로 새 회차가 열리면 지난 회차의 이 기기 사진은 보여 주지 않는다
  url: string // 이 기기의 임시 주소(object URL)
  blob: Blob
  via: CaptureVia
  status: 'uploading' | 'failed' | 'sent'
}

type Notice = { kind: 'error' | 'done'; text: string }

/** 시작 전에 확인할 것: 직전 손님이 아직 있을 수 있음, 사진은 다 찍고 안 보낸 다른 객실 */
type StartAsk = 'guest' | 'unsent'

interface Props {
  L: Locale
  now: Date
  board: LiveBoard
  state: RoomState
  worker: Worker
  receive(event: BoardEvent): void
  /** 문 앞 QR 주소로 들어왔으면 그 방식으로 바로 시작한다 */
  autoStart?: ScanSource
  onAutoStarted(): void
}

export function RoomScreen({ L, now, board, state, worker, receive, autoStart, onAutoStarted }: Props) {
  const { room, task } = state
  const template = board.snapshot.templates.find((tpl) => tpl.roomType === room.type)
  const mine = task?.workerId === worker.id
  const owner = task && board.snapshot.workers.find((w) => w.id === task.workerId)
  // 재청소 요청을 받고 다시 시작하기 전에는 지금 사진이 곧 반려된 지난 사진이다
  const pairs = task ? photoPairs(task, template).map((p) => (task.status === 'redo' ? { ...p, evidence: undefined, previous: p.evidence ?? p.previous } : p)) : []
  // 일부만 다시 하는 재청소면 그 항목만 찍는다. 나머지는 지난 사진을 그대로 쓴다
  const partial = pairs.some((p) => p.kept)
  const progress = photoProgress(pairs)
  const missing = progress.total - progress.done
  const arrival = arrivalOf(state)
  const minutesLeft = minutesUntil(arrival, now)
  // 직전 손님 퇴실 기록이 없는 시작 전 객실: 막지는 않고(기록이 늦게 들어올 수 있어서), 시작 전에 한 번 확인한다
  const stayingGuest = mine && task?.status === 'assigned' ? notCheckedOut(state, now) : undefined
  // 사진은 다 찍고 안 보낸 내 다른 객실: 이 객실을 시작하기 전에 먼저 보낼지 묻는다
  const unsent = mine && (task?.status === 'assigned' || task?.status === 'redo') ? unsentRoom(board.snapshot, worker.id, room.id) : undefined
  const startAsks: StartAsk[] = [...(stayingGuest ? ['guest' as const] : []), ...(unsent ? ['unsent' as const] : [])]

  const [busy, setBusy] = useState<'start' | 'submit'>()
  const [notice, setNotice] = useState<Notice>()
  const [confirming, setConfirming] = useState(false)
  const [asking, setAsking] = useState<{ ask: StartAsk; source: ScanSource; answered: StartAsk[] }>()
  const [shots, setShots] = useState<Record<string, LocalShot>>({})
  const queue = useRef<Promise<void>>(Promise.resolve())
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  /** 시작 전에 물을 것(직전 손님, 안 보낸 객실)을 하나씩 묻고, 다 답하면 시작한다. sendFirst면 안 보낸 객실을 먼저 보낸다 */
  const start = async (source: ScanSource, answered: StartAsk[] = [], sendFirst = false) => {
    if (!mine) return // 남의 객실 QR이면 시작 요청을 보내지 않는다. 화면은 '담당: 누구' 안내만 보여 준다
    const ask = startAsks.find((a) => !answered.includes(a))
    if (ask) return setAsking({ ask, source, answered })
    setAsking(undefined)
    setBusy('start')
    setNotice(undefined)
    try {
      if (sendFirst && unsent?.task) receive(await api.submit(unsent.task.id, worker.id))
      receive(await api.scan(room.id, worker.id, source))
    } catch (error) {
      setNotice({ kind: 'error', text: failureText(L, error) })
    } finally {
      setBusy(undefined)
    }
  }

  const started = useRef(false)
  useEffect(() => {
    if (!autoStart || started.current) return
    started.current = true
    void start(autoStart)
    onAutoStarted() // 주소에서 src를 지워 새로고침해도 다시 시작하지 않게
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 들어온 순간 한 번만
  }, [autoStart])

  const send = (itemId: string, shot: LocalShot) => {
    if (!task) return
    const mark = (status: LocalShot['status']) => setShots((prev) => (prev[itemId]?.url === shot.url ? { ...prev, [itemId]: { ...shot, status } } : prev))
    queue.current = queue.current.then(async () => {
      try {
        receive(await api.addPhoto(task.id, worker.id, itemId, shot.via, shot.blob))
        mark('sent')
      } catch (error) {
        mark('failed')
        setNotice({ kind: 'error', text: failureText(L, error) })
      }
    })
  }

  const pick = async (item: ChecklistItem, file: File | undefined) => {
    if (!file) return
    setNotice(undefined)
    setConfirming(false)
    const via = captureVia(file.lastModified, Date.now())
    const blob = await shrinkImage(file)
    const shot: LocalShot = { round: task?.scan?.startedAt, url: URL.createObjectURL(blob), blob, via, status: 'uploading' }
    urls.current.push(shot.url)
    setShots((prev) => ({ ...prev, [item.id]: shot }))
    send(item.id, shot)
  }

  const submit = async () => {
    if (!task) return
    if (missing > 0 && !confirming) return setConfirming(true)
    setBusy('submit')
    setNotice(undefined)
    try {
      receive(await api.submit(task.id, worker.id))
      setConfirming(false)
    } catch (error) {
      setNotice({ kind: 'error', text: failureText(L, error) })
    } finally {
      setBusy(undefined)
    }
  }

  const working = mine && task?.status === 'in_progress'
  /** 지금 작업 중인 회차에서 이 기기가 고른 사진. 제출했거나 회차가 바뀌면 서버 사진만 보여 준다 */
  const shotOf = (itemId: string) => {
    const shot = shots[itemId]
    return working && shot && shot.round === task?.scan?.startedAt ? shot : undefined
  }
  const uploading = pairs.some((p) => shotOf(p.item.id)?.status === 'uploading')
  const canStart = mine && (task?.status === 'assigned' || task?.status === 'redo')
  // 재청소 회차: 요청을 받은 뒤(redo)부터 다시 시작해 청소하는 동안(in_progress)까지 이유를 계속 보여 준다.
  // 문 앞 QR로 들어가면 바로 시작되므로, 시작 전에만 보이면 이유를 한 번도 못 보고 청소하게 된다
  const redo = task?.redo && (task.status === 'redo' || task.status === 'in_progress') ? task.redo : undefined
  const elapsed = task?.scan && Math.max(0, Math.floor((now.getTime() - Date.parse(task.scan.startedAt)) / 60_000))

  return (
    <>
      <div className={s.roomHead}>
        <h1 className={s.roomName}>
          {t(L, 'common.room', { name: room.name })} <span className={s.muted} style={{ fontSize: 17, fontWeight: 500 }}>{t(L, `roomType.${room.type}`)}</span>
        </h1>
        <div className={s.roomMeta}>
          {task && <span className={`rp-badge rp-badge--${badgeTone(task.status)}`}>{t(L, `status.${task.status}`)}</span>}
          <span className={minutesLeft !== undefined && minutesLeft <= 90 && task?.status !== 'approved' ? s.rowUrgent : undefined}>
            {checkInText(L, arrival, minutesLeft, isPassed(arrival, now))}
          </span>
          {working && elapsed !== undefined && <span>{t(L, 'worker.elapsed', { minutes: elapsed })}</span>}
        </div>
      </div>

      {!task && <p className={s.bannerInfo}>{t(L, 'worker.noTask')}</p>}
      {task && !mine && <p className={s.bannerInfo}>{t(L, 'worker.notMine', { name: owner?.name ?? '-' })}</p>}

      {redo && (
        <div className={s.bannerWarn} role="status">
          <Icon name="redo" size={18} />
          <span className={s.bannerText}>
            <span>{t(L, 'worker.redoTitle')}</span>
            <span className={s.bannerSub}>{t(L, 'worker.redoReason', { reason: t(L, `redo.${redo.reason}`) })}</span>
            {partial && <span className={s.bannerSub}>{t(L, 'worker.redoItems', { items: pairs.filter((p) => !p.kept).map((p) => t(L, p.item.labelKey)).join(', ') })}</span>}
            {redo.note && <span className={s.bannerSub}>{t(L, 'worker.redoNote', { note: redo.note })}</span>}
          </span>
        </div>
      )}
      {stayingGuest && (
        <div className={s.bannerWarn} role="status">
          <Icon name="door" size={18} />
          <span className={s.bannerText}>
            <span>{t(L, 'worker.notCheckedOut')}</span>
            <span className={s.bannerSub}>{t(L, 'worker.notCheckedOutNote', { time: formatClock(stayingGuest.checkOut) })}</span>
          </span>
        </div>
      )}
      {mine && task?.status === 'submitted' && <p className={s.bannerDone} role="status"><Icon name="check-circle" size={18} /> {t(L, 'worker.submitted')}</p>}
      {mine && task?.status === 'approved' && <p className={s.bannerDone} role="status"><Icon name="check-circle" size={18} /> {t(L, 'worker.approved')}</p>}
      {notice && <p className={notice.kind === 'error' ? s.bannerError : s.bannerDone} role="alert">{notice.text}</p>}

      {canStart && (
        <div className={s.section}>
          {asking?.ask === 'guest' ? (
            <>
              <span className={s.footRow} role="alert" style={{ color: 'var(--warning-text)' }}>{t(L, 'worker.notCheckedOutConfirm')}</span>
              <div className={s.footButtons}>
                <button type="button" className={`rp-btn rp-btn--secondary ${s.bigBtn}`} onClick={() => setAsking(undefined)}>{t(L, 'common.cancel')}</button>
                <button type="button" className={`rp-btn rp-btn--primary ${s.bigBtn}`} disabled={busy === 'start'} onClick={() => void start(asking.source, [...asking.answered, 'guest'])}>
                  {busy === 'start' ? t(L, 'worker.starting') : t(L, 'worker.startAnyway')}
                </button>
              </div>
            </>
          ) : asking?.ask === 'unsent' && unsent ? (
            <>
              <span className={s.footRow} role="alert" style={{ color: 'var(--warning-text)' }}>{t(L, 'worker.unsentConfirm', { room: unsent.room.name })}</span>
              <div className={s.footButtons}>
                <button type="button" className={`rp-btn rp-btn--secondary ${s.bigBtn}`} disabled={busy === 'start'} onClick={() => void start(asking.source, [...asking.answered, 'unsent'])}>
                  {t(L, 'worker.startWithoutSending')}
                </button>
                <button type="button" className={`rp-btn rp-btn--primary ${s.bigBtn}`} disabled={busy === 'start'} onClick={() => void start(asking.source, [...asking.answered, 'unsent'], true)}>
                  {busy === 'start' ? t(L, 'worker.starting') : t(L, 'worker.sendAndStart', { room: unsent.room.name })}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className={`rp-btn rp-btn--primary ${s.bigBtn}`} disabled={busy === 'start'} onClick={() => void start('qr')}>
              <Icon name="door" size={20} /> {busy === 'start' ? t(L, 'worker.starting') : t(L, task?.status === 'redo' ? 'worker.redoStart' : 'worker.scanToStart')}
            </button>
          )}
          <p className={`caption ${s.muted} ${s.sectionNote}`} style={{ marginTop: 0 }}>{t(L, 'worker.scanDemo')}</p>
        </div>
      )}

      {working && <p className={`body-md ${s.muted}`} style={{ margin: '0 var(--space-1)' }}>{t(L, 'worker.photoGuide')}</p>}

      {pairs.length > 0 && (
        <div className={s.items}>
          {pairs.map((pair) => (
            <ItemCard key={pair.item.id} L={L} pair={pair} shot={shotOf(pair.item.id)} working={!!working} retake={partial && !pair.kept}
              onPick={(file) => void pick(pair.item, file)}
              onRetry={() => { const shot = shots[pair.item.id]; if (shot) { setShots((p) => ({ ...p, [pair.item.id]: { ...shot, status: 'uploading' } })); send(pair.item.id, { ...shot, status: 'uploading' }) } }}
            />
          ))}
        </div>
      )}

      {working && (
        <div className={s.foot}>
          {confirming ? (
            <>
              <span className={s.footRow} role="alert" style={{ color: 'var(--warning-text)' }}>{t(L, 'worker.missingConfirm', { count: missing })}</span>
              <div className={s.footButtons}>
                <button type="button" className={`rp-btn rp-btn--secondary ${s.bigBtn}`} onClick={() => setConfirming(false)}>{t(L, 'common.cancel')}</button>
                <button type="button" className={`rp-btn rp-btn--primary ${s.bigBtn}`} disabled={busy === 'submit' || uploading} onClick={() => void submit()}>
                  {busy === 'submit' ? t(L, 'common.sending') : t(L, 'worker.submitAnyway')}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className={s.footRow}>
                <span>{missing > 0 ? t(L, 'worker.photosLeft', { count: missing }) : t(L, 'worker.photoCount', progress)}</span>
                {uploading && <span className={s.muted}>{t(L, 'worker.uploading')}</span>}
              </span>
              <button type="button" className={`rp-btn rp-btn--primary ${s.bigBtn}`} disabled={busy === 'submit' || uploading} onClick={() => void submit()}>
                <Icon name="check" size={20} /> {busy === 'submit' ? t(L, 'common.sending') : t(L, 'worker.submit')}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}

function badgeTone(status: string): string {
  if (status === 'approved') return 'positive'
  if (status === 'submitted' || status === 'in_progress') return 'brand'
  if (status === 'redo') return 'risk'
  return 'neutral'
}

interface ItemCardProps {
  L: Locale
  pair: PhotoPair
  shot?: LocalShot
  working: boolean
  retake: boolean // 일부만 다시 하는 재청소에서 다시 찍을 항목
  onPick(file: File | undefined): void
  onRetry(): void
}

function ItemCard({ L, pair, shot, working, retake, onPick, onRetry }: ItemCardProps) {
  const { item, evidence, previous, kept } = pair
  const label = t(L, item.labelKey)
  const has = !!evidence || shot?.status === 'sent'
  return (
    <figure className={`${s.item}${kept ? ` ${s.itemKept}` : ''}`}>
      <figcaption className={s.itemHead}>
        <span className={s.itemText}>
          <span className="label-md">{label}</span>
          <span className={`caption ${s.muted}`}>{t(L, kept ? 'worker.keptHint' : `${item.labelKey}.hint`)}</span>
        </span>
        {retake && !has && <span className="rp-badge rp-badge--risk">{t(L, 'worker.retakeThis')}</span>}
        {has && <span className={s.itemDone}><Icon name="check-circle" size={20} label={t(L, 'status.submitted')} /></span>}
      </figcaption>
      <div className={s.pair}>
        <div className="rp-ph">
          <Photo src={item.referencePhotoUrl} alt={`${label} ${t(L, 'worker.reference')}`} />
          <span className="rp-ph__tag">{t(L, 'worker.reference')}</span>
        </div>
        <Shot L={L} label={label} evidence={evidence} previous={working && !kept ? undefined : previous} previousTag={kept ? 'worker.kept' : 'worker.lastRound'} shot={shot} onRetry={onRetry} />
      </div>
      {working && !kept && (
        <div className={s.actions}>
          <label className={`rp-btn rp-btn--${has ? 'secondary' : 'primary'} rp-btn--md ${s.fileBtn}`}>
            <Icon name="camera" size={18} /> {has ? t(L, 'worker.retake') : t(L, 'worker.takePhoto')}
            <input type="file" accept="image/*" capture="environment" disabled={shot?.status === 'uploading'}
              onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </div>
      )}
    </figure>
  )
}

/** 내 사진 칸: 이 기기 사진(올리는 중/실패) → 서버 사진 → 지난 회차 사진 → 빈칸 순으로 보여 준다 */
function Shot({ L, label, evidence, previous, previousTag, shot, onRetry }: { L: Locale; label: string; evidence?: PhotoPair['evidence']; previous?: PhotoPair['previous']; previousTag: string; shot?: LocalShot; onRetry(): void }) {
  if (shot) {
    return (
      <div className={`rp-ph${shot.via === 'file' ? ' rp-ph--flagged' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 이 기기에서 고른 사진의 임시 주소 */}
        <span className={s.layer}><img src={shot.url} alt="" /></span>
        {shot.status === 'sent' && evidence && <span className={s.layer}><Photo key={evidence.photoId} src={evidence.photoUrl} alt={label} /></span>}
        {shot.status === 'uploading' && <span className={s.overlay}>{t(L, 'worker.uploading')}</span>}
        {shot.status === 'failed' && (
          <span className={s.overlay}>
            {t(L, 'worker.uploadFailed')}
            <button type="button" className={s.overlayBtn} onClick={onRetry}><Icon name="redo" size={14} /> {t(L, 'worker.resend')}</button>
          </span>
        )}
        {shot.via === 'file' && <span className="rp-ph__tag rp-ph__tag--right"><Icon name="image" size={14} /> {t(L, 'worker.fromAlbum')}</span>}
      </div>
    )
  }
  if (evidence) {
    return (
      <div className={`rp-ph${evidence.capturedVia === 'file' ? ' rp-ph--flagged' : ''}`}>
        <Photo key={evidence.photoId} src={evidence.photoUrl} alt={label} />
        <span className="rp-ph__stamp">{formatClock(evidence.capturedAt)}</span>
        {evidence.capturedVia === 'file' && <span className="rp-ph__tag rp-ph__tag--right"><Icon name="image" size={14} /> {t(L, 'worker.fromAlbum')}</span>}
      </div>
    )
  }
  if (previous) {
    return (
      <div className="rp-ph">
        <Photo key={previous.photoId} src={previous.photoUrl} alt={`${label} ${t(L, previousTag)}`} />
        <span className="rp-ph__tag">{t(L, previousTag)}</span>
      </div>
    )
  }
  return (
    <div className="rp-ph">
      <span className="rp-ph__empty"><Icon name="camera" size={22} /></span>
    </div>
  )
}
