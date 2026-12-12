# ARCHITECTURE — 프로젝트 구조

상태: **백엔드(Kotlin/Spring)와 프론트엔드(Next.js)로 분리 완료. 매니저·청소자 화면이 웹소켓으로 같은 보드를 실시간으로 본다**(2026-12-11). "현재 상태" 기준으로 덮어쓴다.

## 왜 나눴나

처음에는 브라우저 저장소(IndexedDB) 하나로 두 화면을 돌렸다. 그 구조에서는 청소자가 사진을 올려도 매니저 화면이 알 수 없고(같은 브라우저 안에서만 공유), 저장할 때마다 전체를 다시 읽었다.
지원 공고가 프론트·백을 함께 하는 소프트웨어 엔지니어 자리이고, 문제 정의(입실 전 예외 관제)가 "현장에서 생긴 일이 관제 화면에 바로 떠야 한다"를 요구해서 다음처럼 나눴다.

- **규칙과 상태 전이는 서버(Kotlin)** 에 둔다. 판정이 한 곳에서만 계산되고, 두 화면은 같은 결과를 본다.
- **쓰기는 REST, 변경 알림은 웹소켓(STOMP)**. 쓰기 응답과 웹소켓 이벤트가 같은 모양(바뀐 객실 하나의 상태 + 번호)이라 화면은 한 가지 규칙으로 합친다.
- 기술은 공고 스택에 맞췄다: Kotlin + Spring Boot, PostgreSQL, Next.js.

## 폴더 구조

```
roomproof/
  PLAN.md                목표, 작업 목록, 진행 상황 (이어받기용)
  docs/                  RESEARCH, VISION, ARCHITECTURE(본 문서), DATA-FLOW, AI-LOG, DESIGN-REFERENCES
  backend/               Kotlin 2.4 + Spring Boot 4.2 (Gradle, JDK 25)
    compose.yaml         개발용 PostgreSQL 17 (bootRun이 자동으로 띄움)
    src/main/kotlin/com/roomproof/
      domain/            순수 Kotlin. 스프링·JSON을 모른다 (테스트의 중심)
        Model.kt         객실, 예약, 점검표, 작업, 판정 타입. enum은 code(문자열)를 가진다
        RuleConfig.kt    규칙 임계값, 객실 유형별 기준 소요 시간 (가정값)
        TaskActions.kt   상태 전이: startTask(재청소면 새 회차), addEvidence, submitTask, approveTask, requestRedo
        rules/           Rules.kt(evaluateRoom), TimeRules.kt(입실 지연·입실 임박·안내 미발송·체크아웃 지연), ReviewRules.kt(증빙·소요 시간)
      seed/DemoSeed.kt   데모 장면 buildSeed(now): 16객실, 작업자 3명, now 기준 상대 시각
      store/BranchStore.kt  JdbcClient로 직접 SQL. 낙관적 잠금(version), 사진 bytea
      app/               BoardReader(보드·객실 읽기 + 판정), TaskCommands(쓰기 명령, 담당자 확인), ReservationCommands(출입 안내 보냄 기록), 데모 시드
      api/               REST 컨트롤러, DTO(코드 → 문자열, 사진 id → URL), 오류(ProblemDetail + code)
      realtime/          BoardPublisher(번호 매기기와 방송), 구독 시 전체 상태, 1분 판정 갱신, STOMP 설정
    src/main/resources/
      application.yaml   포트 8080, 허용 출처, 판정 갱신 주기
      db/migration/      Flyway 스키마. V1__init.sql, V2__redo_requests.sql(재청소 요청을 이력 테이블로)
    src/test/kotlin/     도메인 단위 테스트 + Testcontainers(PostgreSQL)로 REST·웹소켓 흐름 테스트
  frontend/              Next.js 15 (App Router) + React 19 + TypeScript
    src/
      api/               types.ts(서버 JSON 모양, Dto.kt와 짝), client.ts(fetch 래퍼, ApiError)
      live/              boardState.ts(전체 상태 + 이벤트를 번호 순서로 합치는 순수 함수), useLiveBoard.ts(STOMP 연결 훅)
      features/
        manager/         board.ts(묶음·정렬, 순수), ManagerApp.tsx(오늘 입실 관제), parts.tsx, manager.module.css
        cleaner/         rooms.ts(내 객실·다른 객실 정렬, 순수), CleanerApp.tsx(누구세요·홈), RoomScreen.tsx(시작·촬영·제출),
                         photo.ts(촬영 방식 판정, 사진 줄이기), prefs.ts(이 기기의 작업자·언어), failure.ts(거절 이유 문구)
      lib/               rooms.ts(다음 입실, 직전 투숙, 사진 짝), locale.ts, roomToken.ts(/scan URL), time.ts
      i18n/              ko.ts(키 기준), en.ts, vi.ts + index.ts(t, formatDuration, hasMessage)
      ui/                공용 rp- 스타일, Icon, Photo
      app/               라우트: / , /manager, /cleaner, /scan(문 앞 QR이 여는 주소 → /cleaner로 넘김)
    public/seed/         데모 기준·예시 사진 (SVG 일러스트)
    tests/               node:test. 보드 묶음, 실시간 합치기, 청소자 정렬, 사전 완결성(백엔드 소스와 대조), 언어, 토큰, 시간
```

각 파일 상단에 역할을 한 줄 주석으로 적는다.

## 계층과 의존 방향

백엔드: `api` → `app` → `domain`, `store`. `realtime`은 `app`(BoardReader)을 읽어 방송한다. `domain`은 다른 패키지를 import하지 않는다.
프론트엔드: `app` → `features` → `live`, `api`, `lib`, `i18n`, `ui`. `live/boardState.ts`와 `features/*/board.ts`, `rooms.ts`는 React 없이 순수 함수라 `node --test`로 검증한다.

## 서버 API

| 메서드 | 경로 | 하는 일 | 응답 |
|---|---|---|---|
| GET | `/api/branches/{id}/board` | 지점 전체 상태(객실마다 현재 작업, 예약, 판정) + 작업자, 점검표, 기준 시간 | BoardDto |
| POST | `/api/rooms/{roomId}/scan` `{workerId, source}` | 문 앞 QR·NFC: 객실의 현재 작업을 시작. 재청소면 새 회차 | 이벤트 |
| POST | `/api/tasks/{id}/evidence` (multipart: workerId, itemId, capturedVia, photo) | 항목 사진 저장 | 이벤트 |
| POST | `/api/tasks/{id}/submit` `{workerId}` | 제출(사진이 빠져도 가능, 판정이 잡는다) | 이벤트 |
| POST | `/api/tasks/{id}/approve` | 승인 | 이벤트 |
| POST | `/api/tasks/{id}/redo` `{reason, note?, itemIds}` | 재청소 요청. 다시 할 항목을 하나 이상(items-required), 기타는 메모 필수 | 이벤트 |
| POST | `/api/reservations/{id}/guide-sent` | 출입 안내를 앱 밖에서 보냈다고 남김. 처음 누른 시각을 지킨다(두 번 눌러도 같음) | 이벤트 |
| GET | `/api/photos/{id}` | 올린 사진 (nosniff, 변경 없는 캐시) | 이미지 |
| POST | `/api/demo/reset` | 데모 초기화 | reset 이벤트 |

- 이벤트 = `{type: 'room', seq, room: RoomStateDto}` 또는 `{type: 'reset', seq}`. 쓰기 응답과 웹소켓 메시지가 같다.
- 거절은 409 + `code`(`not-assigned`, `no-task`, `already-submitted`, `not-submitted`, `note-required`, `conflict` 등). 화면은 code를 그 사람이 할 수 있는 일로 바꿔 말한다.
- 사진은 jpeg·png·webp·heic·heif·gif만 받는다. SVG는 스크립트를 담을 수 있어 거절한다.

## 실시간 (STOMP over WebSocket)

- 엔드포인트 `ws://<host>:8080/ws`. 이벤트 토픽 `/topic/branches/{id}`, 전체 상태 `/app/branches/{id}/board`(구독하면 한 번 답하는 `@SubscribeMapping`).
- **번호(seq)**: `BoardPublisher`가 잠금 하나 안에서 번호를 올리고, 커밋된 DB에서 그 객실 상태를 다시 읽어 보낸다. 전체 상태도 같은 잠금 안에서 읽는다. 그래서 "번호가 크면 더 최신"이 항상 맞고, 화면은 객실마다 받은 번호보다 큰 이벤트만 적용한다. 번호는 서버 시작 시각(ms)에서 출발해 재시작 뒤에도 줄지 않는다.
- **연결 순서**: 이벤트 토픽을 먼저 구독하고 전체 상태를 구독한다. 서버는 들어온 순서대로 처리하도록 설정했다(`preserveReceiveOrder`, `preservePublishOrder`). 전체 상태가 오기 전 이벤트는 모아 두었다가 번호 규칙으로 얹는다. 처음에는 SUBSCRIBE 영수증(RECEIPT)을 기다리려 했으나 Spring의 간이 브로커가 보내지 않아(직접 확인) 이 방식으로 바꿨다.
- **끊김**: stompjs가 1.5초 간격으로 다시 붙고, 붙을 때마다 전체 상태를 다시 받는다. 끊긴 동안 화면은 마지막 상태를 그대로 보이고 "다시 연결하는 중"을 표시한다.
- **시간 규칙**: "입실까지 45분" 같은 판정은 시간이 지나면 바뀐다. `FindingsTicker`가 1분마다 판정을 다시 계산해 바뀐 객실만 보낸다. 화면은 숫자만 바뀐 이벤트는 강조하지 않고(작업·예약·판정 종류가 바뀔 때만 줄이 깜빡임), 남은 시간 계산은 서버 시계에 맞춘다(전체 상태의 serverTime으로 차이 보정).
- **한계**: 번호와 방송은 서버 한 대를 전제로 한다. 여러 대로 늘리면 번호를 DB 시퀀스로, 방송을 외부 브로커(RabbitMQ STOMP 릴레이나 Redis pub/sub)로 옮겨야 한다.

## 데이터 저장 (PostgreSQL, Flyway)

- 테이블: rooms, workers, photos, checklist_templates(items jsonb), reservations, cleaning_tasks(점검표 고정본 jsonb, version), redo_requests(재청소 요청 이력: 사유, 메모, 다시 할 항목 jsonb, seq 순서), evidence(seq 순서), demo_meta.
- JPA 대신 JdbcClient로 SQL을 직접 쓴다. 도메인이 불변 data class라 엔티티 매핑보다 읽기 → 순수 함수 → 쓰기가 단순하다.
- **낙관적 잠금**: 작업 저장은 `where version = ?`로 하고 0행이면 409(conflict). 증빙과 재청소 요청은 덧붙인 것만 insert한다(이력은 지우거나 고치지 않는다).
- 사진은 데모라 DB bytea에 둔다. 실서비스라면 객체 저장소(S3) + 미리 서명한 업로드 URL로 옮긴다.
- 판정(Finding)은 저장하지 않는다. 입실 임박·안내 미발송·체크아웃 지연은 시각에 따라 바뀌어 저장하면 곧 틀린 값이 된다. 매니저의 결정은 작업 상태(approved, redo)로 남긴다.

## 핵심 타입 (domain/Model.kt ↔ frontend/src/api/types.ts)

```
Room            { id, name, type: studio|twin|suite }
Worker          { id, name }
Reservation     { id, checkIn, checkOut, actualCheckOut?, guideDueAt, guideSentAt? }
ChecklistItem   { id, labelKey, referencePhotoId }          (DTO에는 referencePhotoUrl)
ChecklistTemplate { id, version, roomType, items }           항목을 바꾸면 version을 올린다
ChecklistSnapshot { templateId, version, lockedAt, items }    작업 시작 때 복사
Evidence        { itemId, photoId, capturedAt, capturedVia: live|file }   (DTO에는 photoUrl, current)
CleaningTask    { id, workerId, status: assigned|in_progress|submitted|approved|redo,
                  scan?: {source, startedAt, endedAt?}, checklist?, evidence[], redoHistory[], approvedAt?, version }
RedoRequest     { reason, note?, requestedAt, itemIds[] }   redo = redoHistory의 마지막 (DTO에 둘 다)
Finding         { ruleId, severity: risk|warn|info, taskId?, reasonKey, params }
```

- **회차**: 재청소 뒤 다시 스캔하면 `scan.startedAt`을 새로 잡고 상태를 in_progress로 돌린다(점검표 고정본은 유지). 이번 회차 증빙은 `capturedAt >= scan.startedAt`인 것이고(`roundEvidence`), 규칙은 이번 회차만 본다. DTO의 `current`가 그 표시라 화면은 지난 사진을 "지난 사진"으로 따로 보인다.
- **부분 재청소**: 재청소 요청은 다시 할 항목(`itemIds`)을 갖는다. 그 요청 뒤에 시작한 회차(`redoRound`)는 그 항목만 새로 찍으면 되고(`requiredItemIds`), 나머지 항목은 지난 회차 마지막 사진을 그대로 쓴다(`carriedEvidence`). 누락은 다시 할 항목만 세고, 일부만 다시 한 회차는 걸린 시간을 기준 시간과 비교하지 않는다(짧은 게 당연해서). 화면은 같은 기준을 `lib/rooms.ts`의 `redoItemIds`로 계산해 `PhotoPair.kept`로 표시한다. 요청은 매번 이력에 쌓이고 매니저 기록에 모두 보인다.
- 화면이 목록으로 보여 줘야 하는 값(`REDO_REASONS`, `SEVERITIES`, `TASK_STATUSES`, `ROOM_TYPES`, `RULE_IDS`)은 프론트에서 `as const` 배열로 두고 타입을 뽑는다.

## 규칙 목록 (임계값은 RuleConfig.kt, 가정값)

| ruleId | 조건 | 심각도 |
|---|---|---|
| `arrival-overdue` | 입실 시각이 지났는데 작업이 승인되지 않음. 제출 전이면 "아직 청소 제출 없음", 제출 뒤면 "사진 검토 전"(`finding.arrivalOverdueReview`). 입실 후 6시간까지만, 투숙 기간이 끝난 예약은 보지 않음 | risk |
| `arrival-risk` | 다음 입실까지 60분 이하인데 작업이 제출되지 않음 | risk |
| `too-fast` | 검토 대기(제출) 작업의 소요 시간이 객실 유형 기준의 0.5배 미만. 부분 재청소 회차는 보지 않음 | warn |
| `too-slow` | 검토 대기 작업의 소요 시간이 기준의 2배 초과 | info |
| `guide-not-sent` | 안내 발송 예정 시각이 지났는데 발송 기록 없음. 그날 체크인 마감(`checkInCutoffHour`, 기본 밤 12시 KST)까지, 체크인이 그보다 늦으면 체크인 시각까지 알린다. 예정 시각부터 1시간마다 `params.reminder`가 올라 화면이 다시 강조하고, 매니저 화면 위 띠에 남는다 | risk |
| `late-checkout` | 다음 입실 **직전 투숙**의 체크아웃이 지연되어 다음 입실과 겹칠 위험(90분 이하) | warn |
| `evidence-gaps` | 검토 대기 작업에서 항목 사진 누락, 앨범 사진(`capturedVia='file'`). 누락은 작업에 고정된 점검표로, 부분 재청소 회차는 다시 할 항목만 판정. 작업을 마치고 한꺼번에 찍는 것은 정상이라 보지 않는다 | warn |

- 규칙은 확정 판정이 아니라 매니저가 먼저 볼 후보를 고르는 신호다.
- `arrival-risk`는 다음 입실(입실 시각이 아직 안 지난 예약)만 보므로, 입실 시각이 지나는 순간 신호가 사라졌다. 손님이 이미 문 앞에 있을 가장 급한 경우가 목록에서 빠지던 문제라 `arrival-overdue`가 그 뒤를 잇는다. 제출로 신호를 거두면 손님이 기다리는 방이 바로 승인해야 할 순간에 목록 위에서 사라져(인물 테스트에서 504·203으로 재현, [PERSONA-TEST.md](PERSONA-TEST.md) H1), 승인할 때까지 단계만 바꿔 남긴다.
- **기준 예약(`arrivalId`)**: 서버가 객실마다 "이 객실이 맞춰야 할 입실"을 정해 `RoomStateDto.arrivalId`로 보낸다(`rules/Rules.kt`의 `arrivalFor`). 입실 시각이 지났어도(6시간 안) 입실 준비(청소 승인, 출입 안내 발송)가 끝나기 전이면 그 예약, 아니면 다음 입실이다. 6시간이 지나도 출입 안내를 안 보냈으면 체크인 마감까지 그 예약을 기준으로 둔다(입실 지연 판정은 6시간에서 끝난다). 두 화면은 이 값만 쓰고(`lib/rooms.ts`의 `arrivalOf`) 시각이 지났으면 "N분 지남"으로 보인다(`isPassed`). 예전에는 화면이 판정의 `reservationId`로 예약을 골라, 판정이 거둬지는 순간 지난 입실을 잃었다. 입실 지연 규칙도 같은 함수를 써서 판정과 기준 예약이 늘 같은 예약을 가리킨다. 1분 갱신은 판정뿐 아니라 기준 예약이 바뀐 객실도 보낸다(승인된 객실은 판정 변화 없이 다음 입실로 넘어가므로).
- 작업과 예약을 잇는 값이 없어, 객실의 현재 작업을 다음(또는 방금 지난) 입실을 위한 청소로 본다. 투숙 중에 다음 청소 작업을 미리 만드는 운영이라면 작업에 예약 id를 붙여야 한다.
- 증빙·소요 시간 규칙은 매니저 결정 전(submitted)에만 낸다. 승인하거나 재청소를 보내면 거두고, 다시 제출하면 다시 판정한다. 안내 미발송·체크아웃 지연은 청소 상태와 무관하게 남는다.
- 안내 발송 예정은 "체크인 당일 정오"를 목업 기본값으로 쓰고, 지점 시간대(KST)로 계산한다.

## 다국어

- 매니저 화면은 한국어 고정. 청소자 화면은 ko/en/vi: 이 기기에 저장한 선택 > 기기 언어(`navigator.languages`) > 한국어. 화면 위 선택 상자로 바꾼다.
- 서버는 문구를 모른다. 판정은 `reasonKey + params`, 재청소 사유는 코드로만 보내고 화면이 그 사람 언어로 번역한다. 매니저가 고른 "머리카락"이 베트남어 화면에는 "Còn tóc"로 보인다.
- 매니저가 쓴 메모(기타 사유)는 번역하지 않고 쓴 그대로 보인다. 청소자 화면은 "메모(원문)"로, 매니저 화면은 보낼 때 "메모는 쓴 그대로 보여요"로 알린다. 가장 흔한 재요청인 "사진 빠짐 · 다시 찍기"(`photo_retake`)는 사유 코드로 두어 메모 없이 전달된다.
- `ko.ts`가 키의 기준이다. 테스트가 en·vi의 키 집합과 자리표시를 ko와 대조하고, **백엔드 Kotlin 소스에서 `"finding.*"`, `"item.*"` 문자열을 모아** 사전에 모두 있는지 본다(언어가 다른 두 코드베이스 사이의 계약 테스트).
- 번역 문구는 AI 초안이며 원어민 검수가 필요하다.

## 청소자 화면 요점

- 이 기기에서 이름을 한 번 고른다(로그인 대신, 범위 밖). 서버는 요청의 workerId가 작업 담당자인지 확인한다.
- 문 앞 QR은 `/scan?room=<id>&src=qr` 주소를 담는다. `/scan`은 형식을 확인해 `/cleaner?room=…&src=qr`로 넘기고, 청소자 화면이 시작 요청을 보낸 뒤 주소에서 `src`를 지운다(새로고침해도 다시 시작하지 않음). 남의 객실이면 화면이 이미 알기 때문에 요청을 보내지 않는다. 객실을 못 찾으면 안내와 함께 내 객실 목록으로 가는 버튼을 둔다. 데모에서는 객실 화면의 시작 버튼이 같은 요청을 보낸다.
- 화면 이동은 `?room=`만 `history.pushState`로 바꾼다. 페이지를 다시 그리지 않아 웹소켓이 끊기지 않는다.
- 촬영은 카메라 버튼 하나(`<input type=file accept=image/* capture=environment>`). 예전 사진 재활용을 막으려고 앨범 버튼은 두지 않는다. 다만 웹은 앨범을 완전히 막지 못해(데스크톱·일부 브라우저는 카메라 대신 파일 창이 열림) 파일 시각이 2분보다 오래됐으면 앨범 사진으로 기록한다. 우회 가능한 신호라 확정 판정에 쓰지 않는다.
- 사진은 고르는 즉시 이 기기에서 보여 주고, 긴 변 1600px JPEG로 줄여 올린다. 같은 작업에 두 장이 동시에 저장되면 낙관적 잠금이 하나를 거절하므로 올리기는 한 줄로 세워 차례로 보낸다.
- 시작 전 객실의 직전 투숙이 예정 퇴실을 지났는데 퇴실 기록이 없으면 "직전 손님 퇴실 기록 없음"을 붙이고 다른 할 일 뒤로 미룬다. 시작은 막지 않고 한 번 확인한다. 서버의 `late-checkout`은 다음 입실 90분 전부터만 나서, 같은 기준을 화면이 계산한다(`lib/rooms.ts`의 `notCheckedOut`).
- 다른 객실을 시작할 때 내가 하는 중인 객실의 사진이 다 찍혀 있으면 먼저 보낼지 묻는다(`unsentRoom`). 시작 전 질문은 직전 손님 → 안 보낸 객실 순으로 하나씩.
- 다른 객실 목록(입실 가까운 순, 담당자 표시)을 함께 보여 준다. 내 일을 끝낸 사람이 급한 객실을 알아보고 매니저에게 도울 수 있다고 알리게. 담당을 넘겨받는 기능은 없다.

## 실행

```
# 1) 백엔드 (Docker 필요: PostgreSQL을 compose로 자동 실행, JDK 25)
cd backend && ./gradlew bootRun          # http://localhost:8080

# 2) 프론트엔드 (Node 22.18+)
cd frontend && npm install && npm run dev -- --port 3217   # http://localhost:3217
```

- 프론트는 같은 출처의 `/api`를 부르고 Next가 `BACKEND_URL`(기본 http://localhost:8080)로 넘긴다. 웹소켓은 화면을 연 호스트의 8080으로 바로 붙는다(`NEXT_PUBLIC_WS_URL`로 바꿀 수 있음). 같은 와이파이의 휴대폰에서 `http://<PC IP>:3217/cleaner`로 열면 청소자 화면이 붙는다(허용 출처는 localhost·127.0.0.1만 열어 두었으니 `roomproof.allowed-origins`에 추가).
- 브라우저 카메라 입력은 HTTPS 또는 localhost에서만 카메라를 바로 연다. 그 밖에서는 파일 선택으로 동작한다.

## 검증 방식

- 백엔드: `cd backend && ./gradlew test` — 102개. 도메인(규칙·경계값, 상태 전이와 재청소 회차·부분 재청소, 데모 장면이 KST 여러 시각에서 같은지)과 흐름 10개(Testcontainers PostgreSQL: 전체 상태 모양, 승인 → 웹소켓 이벤트가 응답과 같음, 재청소 검증, 청소자 흐름, 재청소 회차, 동시 수정 409, 1분 판정 갱신, 웹소켓 전체 상태, 초기화 이벤트, 404, 안내 보냄).
- 프론트엔드: `cd frontend && npm test` — 115개(node:test, 설치 없이 타입 스트리핑). REST 요청은 15초(사진 60초) 넘으면 포기해 "보내는 중"과 사진 올리기 줄이 멈춘 채 남지 않는다(테스트로 고정). `npm run typecheck`, `npm run build`(개발 서버를 띄운 채로는 `NEXT_DIST_DIR=.next-build npx next build`).
- 브라우저(2026-12-11): 매니저·청소자를 다른 탭에 띄워 확인.
  - 청소자 시작·제출이 매니저 목록에 약 130–140ms 뒤 반영되고 바뀐 줄이 잠깐 강조됨.
  - 매니저 재청소(머리카락) → 베트남어 청소자 화면에 "Lý do: Còn tóc", 지난 사진은 "Ảnh lần trước". 다시 시작하면 빈 칸 4개.
  - (12/12) 302호에 욕실 세면대만 다시 요청 → 청소자 화면에 "다시 할 항목: 욕실 세면대", 나머지 세 항목은 "그대로". 다시 시작하면 남은 사진 1장, 사진 없이 바로 제출해도 누락 1장만 잡히고 너무 빠름은 없음.
  - 사진 3장 동시 선택 → 충돌 없이 모두 저장, 앨범 사진은 `file`로 기록되어 매니저 판정에 잡힘.
  - 백엔드를 끄면 "다시 연결하는 중"과 마지막 상태 유지 → 꺼진 동안 DB에서 바꾼 승인이 다시 붙을 때 반영.
  - QR 주소: 내 재청소 객실(NFC) 시작, 남의 객실 거절 문구, 잘못된 주소 안내. 뒤로 가기는 페이지 새로고침 없이.
  - (12/12) 304 "보냈어요" → 안내 미발송과 위 띠가 사라짐. 박민수가 203 사진을 다 찍고 204를 시작 → "먼저 보낼까요?" → 보내고 시작. 매니저 203 할 일이 "제출만". 남의 402 QR은 요청 없이 "보기만". 잘못된 객실 주소에서 "내 객실 목록으로". 820px 폭에서 승인·재요청 줄이 화면 아래에 붙음.
- `npm audit`: next 15에 묶인 postcss 경고 2건. 고치려면 next 16이 필요해 과제 기간에는 올리지 않는다.

## 설계 판단 요약

- 판정을 서버에서만 계산: 두 화면이 같은 결과를 보고, 규칙 변경이 배포 한 번으로 끝난다. 프론트는 묶고 정렬하고 번역만 한다.
- 쓰기 응답을 이벤트로: 쓴 사람은 웹소켓을 기다리지 않고 바로 반영하고, 같은 이벤트가 웹소켓으로 다시 와도 번호가 같아 한 번만 적용된다. 전체를 다시 읽지 않는다.
- 객실 하나 단위 이벤트: 지점 전체(약 23KB)를 매번 보내지 않고 바뀐 객실(1–2KB)만 보낸다.
- 규칙을 파일·클래스 단위로 분리: 규칙 추가가 클래스 추가로 끝난다. too-fast/too-slow는 같은 비율 계산의 양 끝이라 한 규칙.
- 촬영 시각이 몰린 것은 판정하지 않음: 작업을 다 마치고 한꺼번에 찍는 것도 정상이라, 시간 폭 기준도 오탐이 된다(12/12에 몰아찍기 판정을 뺌).
- 점검표를 작업 시작 때 고정: 매니저가 낮에 점검표를 고쳐도 이미 시작한 작업의 누락 판정이 소급해서 바뀌지 않는다.
- "입실 예정"을 24시간 폭으로: 자정 무렵 시연이나 새벽 입실에서도 같은 장면이 유지된다.
- 로그인·권한, 실제 PMS·도어락 연동, 배포 인프라(Terraform·ECS)는 범위 밖. 서버 한 대 전제는 위 "한계"에 적었다.
