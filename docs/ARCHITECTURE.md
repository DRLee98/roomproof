# ARCHITECTURE — 프로젝트 구조

상태: **설계 승인(2026-12-10), 도메인·i18n·저장소·매니저 화면 구현 완료 · 청소자 화면 구현 전**. "현재 상태" 기준으로 덮어쓴다.

## 폴더 구조

```
roomproof/
  README.md              문제 정의, 범위, 가정, 실행 방법, 한계
  PLAN.md                목표, 작업 목록, 진행 상황 (이어받기용)
  docs/
    RESEARCH.md          조사와 근거
    VISION.md            확장 방향 (과제 범위 밖)
    ARCHITECTURE.md      본 문서
    DATA-FLOW.md         데이터 흐름
    AI-LOG.md            AI 활용·검토 기록
  src/
    domain/              프레임워크 무관 순수 로직 (테스트의 중심)
      types.ts           핵심 타입
      config.ts          규칙 임계값, 객실 유형별 기준 소요 시간 (가정값)
      rules/             규칙 한 개당 파일 하나
        context.ts       EvalContext, Rule 타입, 예약 조회 헬퍼
        arrivalRisk.ts
        guideNotSent.ts
        lateCheckout.ts
        evidenceGaps.ts
        durationOutlier.ts  too-fast / too-slow (같은 계산의 양 끝)
        index.ts         evaluateRoom(ctx) → Finding[]
      durations.ts       소요 시간과 기준 대비 비율
      checklist.ts       점검표 고정(lockChecklist), 작업 시작(startTask), 판정 항목(checklistItems)
      review.ts          매니저 결정: approveTask, requestRedo (할 수 없는 결정은 이유와 함께 거절)
      locale.ts          resolveLocale(...)
      roomToken.ts       parseRoomToken(url) → {roomId, source}
    i18n/                ko.ts(키 기준), en.ts, vi.ts + index.ts(t, formatDuration, hasMessage)
    data/
      repository.ts      Repository 인터페이스, StoredPhoto, SeedData, 공통 정렬 기준
      memory.ts          메모리 구현 (테스트, 서버 렌더링)
      indexedDb.ts       브라우저 저장소 구현 (표준 API만)
      seed.ts            데모 데이터 buildSeed(now): 16객실, 작업자 3명, now 기준 상대 시각
      open.ts            앱이 쓸 저장소 열기: IndexedDB, 열거나 시드 넣기 실패 시 메모리로 대신, 비어 있으면 시드
    features/
      RepositoryProvider.tsx  data/open.ts로 저장소를 한 번 열어 화면에 나눠 줌
      worker/            청소자 화면 (작업 목록, 스캔, 촬영, 제출) — 구현 전
      manager/
        board.ts         buildBoard: 객실별 판정과 세 묶음(손댈 객실·입실 예정·나머지), photoPairs, summarizeTask (순수 함수)
        load.ts          화면이 한 번에 읽는 데이터 묶음(loadSnapshot)
        ManagerApp.tsx   오늘 입실 관제 화면 (목록 · 상세 · 승인/재청소)
        parts.tsx        저장된 사진, 소요 시간 막대, 목록 한 줄
        manager.module.css  화면 배치 (1180px 이상 세 칸)
    ui/                  공용 rp- 컴포넌트 스타일과 아이콘 (디자인 시스템에서 가져옴)
    app/                 Next.js 라우트 (얇게 유지): layout(글꼴·토큰·저장소), /, /manager
    lib/time.ts          시간 계산 유틸 (formatClock: 지점 시간대 "14:30")
  public/seed/           데모 기준·예시 사진 (SVG 일러스트)
  tests/                 domain·i18n·data·매니저 보드 단위 테스트 (node:test)
    repositoryContract.ts  저장소 계약. node:assert 없이 써서 브라우저에서도 같은 코드로 돌린다
```

각 파일 상단에 역할을 한 줄 주석으로 적는다.

## 계층과 의존 방향

`app` → `features` → `domain`, `i18n`, `data(인터페이스)`.
`domain`은 순수 유틸인 `lib/time`만 import하고 다른 계층은 import하지 않는다. `data`의 구현체(IndexedDB)는 `features`가 아니라 앱 시작 지점에서만 주입한다.

## 핵심 타입 (types.ts)

```ts
type RoomType = 'studio' | 'twin' | 'suite'            // 가정값
type Locale = 'ko' | 'en' | 'vi'
type ScanSource = 'qr' | 'nfc'
type Severity = 'info' | 'warn' | 'risk'

Room            { id, branchId, name, type: RoomType }
Worker          { id, branchId, name }
Reservation     { id, roomId, checkIn: ISO, checkOut: ISO, actualCheckOut?: ISO,
                  guideSentAt?: ISO, guideDueAt: ISO }
ChecklistItem   { id, labelKey, referencePhotoId }
ChecklistTemplate { id, version, roomType, items: ChecklistItem[] }   // 항목을 바꾸면 version을 올린다
ChecklistSnapshot { templateId, version, items: ChecklistItem[], lockedAt: ISO }  // 작업 시작 때 복사
Evidence        { itemId, photoId, capturedAt: ISO, capturedVia: 'live' | 'file' }
CleaningTask    { id, roomId, workerId, scan: { source: ScanSource, startedAt, endedAt? },
                  checklist?: ChecklistSnapshot,
                  evidence: Evidence[], status: 'assigned'|'in_progress'|'submitted'|'approved'|'redo' }
Finding         { ruleId, severity, roomId, taskId?, reasonKey, params }
RedoReason      'bedding_wrinkle' | 'bathroom_wet' | 'hair_found' | 'odor'
              | 'trash_left' | 'amenity_missing' | 'dust' | 'other'
```

화면이 목록으로 보여 줘야 하는 값(`REDO_REASONS`, `SEVERITIES`, `TASK_STATUSES`, `ROOM_TYPES`, `RULE_IDS`)은 `as const` 배열로 두고 타입을 배열에서 뽑는다. 사유 선택지와 심각도 필터가 이 배열을 쓰고, 테스트는 값마다 사전 키가 있는지 이 배열로 확인한다.

## 모듈 책임과 인터페이스

| 블록 | 책임 | 입력 → 출력 |
|---|---|---|
| `domain/rules/*` | 규칙 하나가 하나의 위험 판단 | `(ctx: EvalContext) → Finding[]` |
| `domain/rules/index` | 한 객실에 전체 규칙 실행, 심각도순 정렬 | `evaluateRoom(ctx) → Finding[]` |
| `domain/durations` | 객실 유형 기준 대비 소요 시간 비율 | `(task, config) → ratio` |
| `domain/checklist` | 작업 시작 때 점검표를 복사해 고정. 다시 찍어도 처음 고정본 유지 | `startTask(task, {source, template, now}) → task`, `checklistItems(task, template?) → items \| null` |
| `domain/locale` | 언어 결정, Accept-Language 해석 | `resolveLocale(saved?, deviceLangs[]) → Locale` |
| `domain/roomToken` | QR/NFC URL 생성·해석 (`/scan?room=…&src=qr\|nfc`) | `parseRoomToken(url) → {roomId, source} \| null` |
| `i18n` | 문구 조회. 고른 언어에 없거나 비면 ko, ko에도 없으면 키 그대로. `{name}`은 값, `{name:duration}`은 분을 "1시간 15분"처럼 | `t(locale, key, params?) → string`, `formatDuration(locale, minutes)`, `hasMessage(key)` |
| `domain/review` | 매니저 결정. 승인은 제출된 작업만, 재청소는 제출·승인된 작업. 기타 사유는 메모 필수 | `approveTask(task, now)`, `requestRedo(task, {reason, note?, now})` → `{ok, task} \| {ok:false, error}` |
| `data/repository` | 저장소 추상화 | 아래 참고 |
| `features/worker` | 청소자 흐름 UI | Repository + domain 사용 |
| `features/manager` | 오늘 입실 관제 UI. 판정·묶음은 `board.ts` 순수 함수로 분리해 node 테스트 | `buildBoard({now, rooms, reservations, tasks, templates, workers, config}) → {attention, arriving, quiet, counts}` |

```ts
interface Repository {
  listRooms(branchId): Promise<Room[]>                      // 호실 이름을 숫자로 읽어 정렬 (9 < 10 < 100)
  getRoom(roomId): Promise<Room | undefined>
  listWorkers(branchId): Promise<Worker[]>
  getTemplate(type): Promise<ChecklistTemplate | undefined> // 객실 유형마다 현재 점검표 하나
  saveTemplate(template): Promise<void>
  listReservations(roomIds: readonly string[]): Promise<Reservation[]>   // 입실 시각순
  listTasks(filter?: { roomId?, workerId?, status? }): Promise<CleaningTask[]>  // id순
  getTask(taskId): Promise<CleaningTask | undefined>
  saveTask(task): Promise<void>
  savePhoto(blob): Promise<string>                          // photoId
  getPhoto(photoId): Promise<StoredPhoto | undefined>       // {kind:'blob', blob} | {kind:'url', url}
  replaceAll(seed: SeedData): Promise<void>                 // 데모 초기화, 한 트랜잭션
  getSeededAt(): Promise<string | undefined>
}
```

- 규칙 결과(`Finding`)는 저장하지 않는다. 입실 임박·안내 미발송·체크아웃 지연은 시각에 따라 바뀌므로 저장하면 곧 틀린 값이 된다. 화면을 열 때마다 `evaluateRoom`으로 다시 계산하고, 매니저의 결정은 작업 상태(`approved`, `redo`)로 남긴다. 처음 설계의 `saveFindings`/`listFindings`는 이 이유로 뺐다.
- 읽고 쓸 때 복사본을 주고받는다. 화면이 받은 객체를 고쳐도 저장값이 바뀌지 않는다(IndexedDB의 구조적 복제와 같은 동작을 메모리 구현도 따른다).
- 시드 사진은 `public/seed`의 주소로, 현장 사진은 Blob으로 저장한다. 화면은 `kind`로 갈라 `<img src>`를 만든다.
- 데모 데이터는 고정 시각이 아니라 `now`(10분 단위로 내림) 기준 상대 시각이다. 언제 시연해도 규칙 6종이 모두 걸리는 같은 장면이 나오고, 객실별 기대 예외는 `tests/seed.test.ts`가 고정한다. 안내 예정 시각도 정오 대신 상대 시각을 쓴다.

`EvalContext = { now, room, task?, template?, reservations, config }`. 평가 단위는 객실(그 객실의 현재 작업과 예약)이다. 규칙은 `now`를 인자로 받아 시간에 의존하지 않는 순수 함수로 유지한다.

## 규칙 목록 (임계값은 config.ts, 가정값)

| ruleId | 조건 | 심각도 |
|---|---|---|
| `arrival-risk` | 다음 입실까지 60분 이하인데 작업이 제출되지 않음 | risk |
| `too-fast` | 검토 대기(제출) 작업의 소요 시간이 객실 유형 기준의 0.5배 미만 | warn |
| `too-slow` | 검토 대기 작업의 소요 시간이 기준의 2배 초과 | info |
| `guide-not-sent` | 안내 발송 예정 시각이 지났는데 발송 기록 없음. 경보는 체크인 후 6시간까지만 유지 | risk |
| `late-checkout` | 다음 입실 **직전 투숙**의 체크아웃이 지연되어 다음 입실과 겹칠 위험(90분 이하). 더 오래된 예약은 보지 않음 | warn |
| `evidence-gaps` | 검토 대기(제출) 작업에서 항목 사진 누락, 파일 업로드(`capturedVia='file'`), 또는 3장 이상이 2분 안에 몰려 촬영됨(몰아찍기). 누락은 작업에 고정된 점검표로 판정하고 `params.version`에 버전을 남긴다 | warn |

안내 발송 예정 시각은 후기·숙소 안내에서 확인한 "체크인 당일 정오"를 목업 기본값으로 쓴다. `noonOf`는 실행 환경 시간대가 아니라 지점 시간대(KST, UTC+9 고정)로 계산한다. 서버가 UTC로 돌면 로컬 기준 계산은 KST 21시가 되기 때문이다.
규칙은 확정 판정이 아니라 매니저가 먼저 볼 후보를 고르는 신호다.
증빙·소요 시간 규칙(`evidence-gaps`, `too-fast`, `too-slow`)은 매니저 결정 전(`submitted`)에만 낸다. 승인하거나 재청소를 보내면 이미 본 신호라 목록에서 거두고, 다시 제출하면 다시 판정한다. 시간 규칙 셋은 청소 상태와 무관하게 남는다.

## 다국어

- 우선순위: 사용자가 저장한 선택 > 기기 언어(`navigator.languages`, 서버는 `Accept-Language`) > 한국어.
- `zh-CN` 같은 값은 앞 언어 코드로 매칭하고, 기기 언어 목록은 순서대로 확인한다.
- 저장은 쿠키(서버·클라이언트 불일치로 인한 깜빡임 방지).
- 점검표 항목은 `labelKey`만 갖고 문구는 사전에 둔다. 항목마다 기준 사진을 함께 보여 언어 의존을 줄인다.
- 재청소 사유는 `RedoReason` 코드로만 전달하고 청소자 화면에서 번역한다 (자유 입력은 사진과 함께 `other`일 때만).
- 매니저 화면은 한국어 고정. 번역 문구는 AI 초안이며 원어민 검수 필요(README에 명시).
- `ko.ts`가 키의 기준이다. `en`, `vi`는 `Messages` 타입이라 키가 빠지면 타입 오류가 나고, 테스트가 키 집합과 자리표시 이름까지 ko와 같은지 한 번 더 본다. 사전은 화면 구분 없이 세 언어 모두 같은 키를 갖는다(매니저 문구 포함, 검사를 단순하게).
- 영어 복수형 처리를 피하려고 개수는 "Photos left: {count}" 꼴로 쓴다. 복수형 엔진은 언어 3개 규모에 과하다.
- 규칙 결과 문구는 `t(locale, finding.reasonKey, finding.params)`, 제목은 `t(locale, 'rule.' + finding.ruleId)`. 점검 항목 촬영 안내는 `labelKey + '.hint'`.

## 검증 방식

- 도메인 단위 테스트: `npm test` = `node --test tests/*.test.ts` (Node ≥22.18 타입 스트리핑, 설치 불필요). 규칙 6종·경계값·정렬, 점검표 고정, 사전 완결성(키·자리표시)과 `t()`, 규칙 결과 3개 언어 번역, 언어 결정, 토큰 해석, 시간 유틸(시간대 독립). 저장소 계약(메모리), 데모 장면과 데이터 무결성. 매니저 결정(승인·재청소)과 보드 묶음·정렬·사진 짝짓기, 저장소 열기의 대체 경로. 현재 128개 통과(TZ=UTC/Asia/Seoul/America/New_York 모두).
- IndexedDB 구현: Node에는 IndexedDB가 없어 `npm test`에서는 건너뛴다(SKIP으로 표시). 같은 계약(`tests/repositoryContract.ts`)을 tsc로 JS로 옮겨 Chromium의 실제 IndexedDB에서 돌려 11개 통과를 확인했다(2026-12-10, 커밋 전 다시 확인). 일부러 고장 낸 구현(초기화 시 지우기 생략, 객실 정렬 생략)은 계약이 잡았다. 앱이 생기면 개발용 화면에서 같은 계약을 돌릴 수 있게 한다.
- 타입 검사: `npm run typecheck`. 빌드: `npm run build` (Next.js 15.5, 정적 페이지 3개).
- 매니저 화면: `npm run dev`로 띄워 브라우저에서 확인했다(2026-12-10). 시드 장면의 묶음·정렬, 503 승인 → 입실 예정으로 이동, 403 재청소(기타 + 메모 없음 거절 → 메모 입력 후 전송), 새로고침 뒤 유지, 데모 초기화, 밝은·어두운 테마, 1440·1024·375px 폭(가로 넘침 없음).
- 저장소 오류: 화면을 연 채 다른 곳에서 DB를 지워 연결을 끊고 "데모 초기화"를 누르면, 고치기 전에는 잡히지 않은 오류만 콘솔에 남고 화면은 그대로였다. 지금은 "저장소를 읽거나 쓰지 못했어요. 새로고침해 주세요"를 보이고, 새로고침하면 DB를 다시 만들어 시드한다(브라우저에서 확인). 승인·재청소 저장 실패도 브라우저 영어 원문 대신 같은 문구를 보인다.
- `npm audit`: next 15에 묶인 postcss 경고 2건. 고치려면 next 16(호환성 깨짐)이 필요해 과제 기간에는 올리지 않는다. 빌드 시점 CSS 처리라 데모 런타임 입력과는 닿지 않는다.

## 설계 판단 요약

- 규칙을 파일 하나씩 분리한 이유: 규칙 추가가 파일 추가로 끝나고, 개별 단위 테스트가 쉽다. 단 too-fast/too-slow는 같은 비율 계산의 양 끝이라 한 파일에 둔다.
- 몰아찍기 판정을 "항목 간 간격"이 아니라 "전체 촬영 시간 폭"으로 정한 이유: 인접 항목은 연달아 찍는 게 정상이라 간격 기준은 오탐이 많다. 청소 과정 중이 아니라 끝에 한꺼번에 찍었는지가 실제 의심 신호다.
- Repository 인터페이스는 하나만 둔다: 과잉 추상화를 피하되 실서비스 전환 지점은 확보한다.
- 점검표를 작업 시작 때 고정하는 이유: 매니저가 낮에 점검표를 고치면, 고정하지 않은 구조에서는 이미 보낸 작업의 "사진 누락" 판정이 소급해서 바뀐다(항목이 늘면 없던 누락이 생기고, 빠지면 있던 누락이 사라진다). 고정본이 없는 예전 작업만 현재 템플릿으로 판정한다.
- `domain`을 프레임워크와 분리한 이유: 핵심 가치(규칙)를 UI 없이 검증할 수 있다.
- "입실 예정"을 달력 날짜(오늘) 대신 24시간 폭으로 정한 이유: 자정 무렵 시연이나 새벽 입실에서 같은 장면이 유지되고, 지점 시간대 날짜 계산을 화면에 끌어오지 않아도 된다.
- 매니저 화면은 판정·묶음(`board.ts`)과 그리기(`ManagerApp.tsx`)를 나눴다. 정렬·묶음은 node 테스트로 고정하고, 화면은 브라우저에서 흐름을 확인한다.
