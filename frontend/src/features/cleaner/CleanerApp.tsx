'use client'
// 청소자 화면. 휴대폰으로 연다. 이 기기에서 이름을 한 번 고르면 내 객실과 다른 객실이 실시간으로 보인다.
// 문 앞 QR은 /scan?room=…&src=qr 주소를 담고, 그 주소는 /cleaner?room=…&src=qr 로 넘어와 바로 작업을 시작한다.
// 화면 이동은 주소의 ?room= 만 바꾼다(history.pushState). 페이지를 다시 그리지 않아 웹소켓 연결이 그대로 유지된다.

import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { DEMO_BRANCH_ID, type Locale, type ScanSource, type Worker } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'
import { SUPPORTED_LOCALES } from '../../lib/locale.ts'
import { formatClock } from '../../lib/time.ts'
import { serverNow, type LiveBoard } from '../../live/boardState.ts'
import { useLiveBoard, type Connection } from '../../live/useLiveBoard.ts'
import { Icon } from '../../ui/Icon.tsx'
import s from './cleaner.module.css'
import { loadPrefs, savePrefs, type CleanerPrefs } from './prefs.ts'
import { RoomScreen } from './RoomScreen.tsx'
import { checkInText, cleanerBoard, type CleanerRow } from './rooms.ts'

const TICK_MS = 30_000 // 남은 시간, 걸린 시간 표시 갱신
const URGENT_MINUTES = 90 // 입실이 이 안이면 빨갛게

/** ?room= 만 바꿔 화면을 옮긴다. replace면 뒤로 가기 기록을 남기지 않는다 */
function go(roomId?: string, replace = false) {
  const url = roomId ? `/cleaner?room=${encodeURIComponent(roomId)}` : '/cleaner'
  if (replace) window.history.replaceState(null, '', url)
  else {
    window.history.pushState(null, '', url)
    window.scrollTo({ top: 0 })
  }
}

function useServerClock(board: LiveBoard | undefined): Date {
  const [localNow, setLocalNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setLocalNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])
  return board ? serverNow(board, localNow) : new Date(localNow)
}

export function CleanerApp() {
  const params = useSearchParams()
  const roomId = params.get('room') ?? undefined
  const src = params.get('src')
  const scanSource: ScanSource | undefined = src === 'qr' || src === 'nfc' ? src : undefined
  const invalidScan = params.get('scan') === 'invalid'

  const [prefs, setPrefs] = useState<CleanerPrefs>()
  useEffect(() => setPrefs(loadPrefs()), []) // 기기 저장소는 브라우저에서만 읽는다
  const locale = prefs?.locale
  useEffect(() => {
    if (locale) document.documentElement.lang = locale
  }, [locale])

  const live = useLiveBoard(DEMO_BRANCH_ID)
  const now = useServerClock(live.board)

  if (!prefs || !live.board) return <Skeleton L={prefs?.locale ?? 'ko'} connection={live.connection} />
  const update = (next: CleanerPrefs) => setPrefs(savePrefs(next))
  const L = prefs.locale
  const worker = live.board.snapshot.workers.find((w) => w.id === prefs.workerId)

  if (!worker) {
    return (
      <Shell L={L} onLocale={(l) => update({ ...prefs, locale: l })} connection={live.connection} title="roomproof">
        <PickWorker L={L} board={live.board} onPick={(id) => update({ ...prefs, workerId: id })} />
      </Shell>
    )
  }

  const room = roomId ? live.board.rooms[roomId] : undefined
  const shell = {
    L,
    onLocale: (l: Locale) => update({ ...prefs, locale: l }),
    connection: live.connection,
    worker,
    onSwitch: () => update({ ...prefs, workerId: undefined }),
  }

  if (roomId) {
    return (
      <Shell {...shell} title={room ? t(L, 'common.room', { name: room.room.name }) : t(L, 'worker.today')} onBack={() => (history.length > 1 ? history.back() : go())}>
        {room ? (
          <RoomScreen
            key={roomId}
            L={L}
            now={now}
            board={live.board}
            state={room}
            worker={worker}
            receive={live.receive}
            autoStart={scanSource}
            onAutoStarted={() => go(roomId, true)}
          />
        ) : (
          <div className={s.section}>
            <p className={s.bannerError} role="alert"><Icon name="alert" size={18} /> {t(L, 'worker.scanFailed')}</p>
            <button type="button" className="rp-btn rp-btn--primary" onClick={() => go(undefined, true)}>{t(L, 'worker.backToMine')}</button>
          </div>
        )}
      </Shell>
    )
  }

  return (
    <Shell {...shell} title={t(L, 'worker.today')}>
      {invalidScan && <p className={s.bannerError} role="alert"><Icon name="alert" size={18} /> {t(L, 'worker.scanFailed')}</p>}
      <Home L={L} now={now} board={live.board} worker={worker} />
    </Shell>
  )
}

interface ShellProps {
  L: Locale
  title: string
  connection: Connection
  onLocale(locale: Locale): void
  worker?: Worker
  onSwitch?(): void
  onBack?(): void
  children: React.ReactNode
}

function Shell({ L, title, connection, onLocale, worker, onSwitch, onBack, children }: ShellProps) {
  const live = connection === 'live'
  return (
    <div className={s.page}>
      <header className={s.top}>
        <div className={s.topInner}>
          {onBack ? (
            <button type="button" className={s.backBtn} onClick={onBack} aria-label={t(L, 'common.back')}><Icon name="back" size={22} /></button>
          ) : (
            <span className={s.brandMark}><Icon name="door" size={16} /></span>
          )}
          <span className={s.topTitle}>
            <span className="label-md">{title}</span>
            <span className={`${s.conn} ${live ? s.connLive : s.connDown}`} role="status">
              <span className={s.connDot} aria-hidden="true" />
              {t(L, live ? 'live.live' : connection === 'reconnecting' ? 'live.reconnecting' : 'live.connecting')}
            </span>
          </span>
          <label>
            <span className="visually-hidden">{t(L, 'settings.language')}</span>
            <select className={s.lang} value={L} onChange={(e) => onLocale(e.target.value as Locale)}>
              {SUPPORTED_LOCALES.map((l) => <option key={l} value={l}>{t(l, `locale.${l}`)}</option>)}
            </select>
          </label>
          {worker && onSwitch && (
            <button type="button" className="rp-btn rp-btn--quiet rp-btn--sm" onClick={onSwitch} title={t(L, 'worker.switchWorker')}>
              <span className="rp-ava" aria-hidden="true">{worker.name.slice(0, 1)}</span>
              <span className="visually-hidden">{worker.name} · {t(L, 'worker.switchWorker')}</span>
            </button>
          )}
        </div>
      </header>
      <main className={s.column}>{children}</main>
    </div>
  )
}

function PickWorker({ L, board, onPick }: { L: Locale; board: LiveBoard; onPick(id: string): void }) {
  const states = Object.values(board.rooms)
  return (
    <section className={s.section} aria-labelledby="pick-title">
      <h1 id="pick-title" className="title-lg" style={{ margin: 'var(--space-2) var(--space-1) 0' }}>{t(L, 'worker.pickWho')}</h1>
      <p className={`body-md ${s.muted} ${s.sectionNote}`} style={{ marginTop: 0 }}>{t(L, 'worker.pickWhoNote')}</p>
      <div className={s.pick}>
        {board.snapshot.workers.map((w) => {
          const total = states.filter((st) => st.task?.workerId === w.id).length
          return (
            <button key={w.id} type="button" className={s.pickBtn} onClick={() => onPick(w.id)}>
              <span className={`rp-ava ${s.ava}`} aria-hidden="true">{w.name.slice(0, 1)}</span>
              <span className={s.pickName}>{w.name}</span>
              <span className={`caption ${s.muted}`}>{t(L, 'worker.myRooms')} {total}</span>
              <Icon name="chevron" size={18} />
            </button>
          )
        })}
      </div>
    </section>
  )
}

const urgent = (row: CleanerRow) => row.minutesToArrival !== undefined && row.minutesToArrival <= URGENT_MINUTES


function Home({ L, now, board, worker }: { L: Locale; now: Date; board: LiveBoard; worker: Worker }) {
  const b = cleanerBoard({ now, rooms: Object.values(board.rooms), workers: board.snapshot.workers, templates: board.snapshot.templates, workerId: worker.id })
  return (
    <>
      <section className={s.section} aria-label={t(L, 'worker.nextRoom')} style={{ marginTop: 'var(--space-2)' }}>
        {b.next ? (
          <button type="button" className={s.next} onClick={() => go(b.next!.state.room.id)}>
            <span className={`label-sm ${s.nextLabel}`}>{t(L, 'worker.nextRoom')} · {worker.name}</span>
            <span className={s.nextRoom}>{t(L, 'common.room', { name: b.next.state.room.name })}</span>
            <span className={s.nextMeta}>
              <span>{t(L, `status.${b.next.state.task!.status}`)}{b.next.photos && ` · ${t(L, 'worker.photoCount', b.next.photos)}`}</span>
              <span className={urgent(b.next) ? s.nextUrgent : undefined}>{checkInText(L, b.next.arrival, b.next.minutesToArrival, b.next.passed)}</span>
              {b.next.notCheckedOut && <span className={s.nextUrgent}>{t(L, 'worker.notCheckedOut')}</span>}
            </span>
            <span className={s.chevron}><Icon name="chevron" size={22} /></span>
          </button>
        ) : (
          <p className={s.allDone}><Icon name="check-circle" size={22} /> {t(L, 'worker.allDone')}</p>
        )}
      </section>

      <section className={s.section} aria-labelledby="mine-title">
        <h2 id="mine-title" className={`label-md ${s.sectionHead}`}>
          <span>{t(L, 'worker.myRooms')}</span>
          {b.left > 0 && <span className={`caption ${s.muted}`}>{t(L, 'worker.roomsLeft', { count: b.left })}</span>}
        </h2>
        <div className={s.list}>
          {b.mine.map((row) => (
            <Row key={row.state.room.id} row={row} flashKey={board.changedAt[row.state.room.id]}
              title={t(L, `status.${row.state.task!.status}`)}
              detail={[row.notCheckedOut && t(L, 'worker.notCheckedOut'), checkInText(L, row.arrival, row.minutesToArrival, row.passed)].filter(Boolean).join(' · ')}
              time={row.photos && `${row.photos.done}/${row.photos.total}`}
            />
          ))}
        </div>
      </section>

      <section className={s.section} aria-labelledby="others-title">
        <h2 id="others-title" className={`label-md ${s.sectionHead}`}><span>{t(L, 'worker.otherRooms')}</span></h2>
        <p className={`caption ${s.muted} ${s.sectionNote}`}>{t(L, 'worker.otherRoomsNote')}</p>
        <div className={s.list}>
          {b.others.map((row) => (
            <Row key={row.state.room.id} row={row} flashKey={board.changedAt[row.state.room.id]}
              title={row.state.task ? t(L, `status.${row.state.task.status}`) : t(L, 'worker.noTask')}
              detail={row.worker ? t(L, 'worker.assignee', { name: row.worker.name }) : t(L, 'worker.unassigned')}
              time={row.arrival && (row.passed ? t(L, 'common.minutesPast', { minutes: Math.abs(row.minutesToArrival!) }) : t(L, 'worker.checkInAt', { time: formatClock(row.arrival.checkIn) }))}
            />
          ))}
        </div>
      </section>
    </>
  )
}

function Row({ row, title, detail, time, flashKey }: { row: CleanerRow; title: string; detail: string; time?: string; flashKey?: number }) {
  const status = row.state.task?.status
  return (
    <button type="button" className={`rp-finding ${s.rowBtn}`} onClick={() => go(row.state.room.id)}>
      {flashKey !== undefined && <span key={flashKey} className="rp-finding__flash" aria-hidden="true" />}
      <span className={`${s.dot} ${s[`dot_${status ?? 'none'}`]}`} aria-hidden="true" />
      <span className="rp-finding__room">{row.state.room.name}</span>
      <span className="rp-finding__text">
        <span className="rp-finding__title">{title}</span>
        <span className={`rp-finding__detail${row.notCheckedOut || (row.mine && urgent(row) && status !== 'submitted' && status !== 'approved') ? ` ${s.rowUrgent}` : ''}`}>{detail}</span>
      </span>
      {time && <span className={`rp-finding__time${row.passed ? ` ${s.rowUrgent}` : ''}`}>{time}</span>}
    </button>
  )
}

function Skeleton({ L, connection }: { L: Locale; connection: Connection }) {
  const bar = (width: string, height = 14) => <span className="rp-skel" style={{ width, height }} />
  return (
    <div className={s.page} aria-busy="true">
      <header className={s.top}>
        <div className={s.topInner}>
          <span className={s.brandMark}><Icon name="door" size={16} /></span>
          <span className={s.topTitle}>
            {bar('96px')}
            <span className={`${s.conn} ${s.connDown}`} role="status"><span className={s.connDot} aria-hidden="true" />{t(L, connection === 'reconnecting' ? 'live.reconnecting' : 'live.connecting')}</span>
          </span>
        </div>
      </header>
      <main className={s.column}>
        <div className={s.skel} style={{ marginTop: 'var(--space-2)' }}>
          {bar('100%', 120)}
          {bar('40%')}
          {bar('100%', 60)}
          {bar('100%', 60)}
          {bar('100%', 60)}
        </div>
      </main>
    </div>
  )
}

