# DATA-FLOW — 데이터 흐름

상태: **구현된 흐름**(2026-12-11). 서버(Kotlin/Spring)가 규칙과 상태 전이를 갖고, 매니저·청소자 화면(Next.js)은 같은 보드를 웹소켓으로 받는다.

## 공통 패턴

```
화면 ──REST 쓰기──▶ Controller ─▶ TaskCommands(담당자 확인 + 도메인 순수 함수) ─▶ BranchStore(version 확인 후 저장)
  ▲                                     │ 커밋 후
  │ 응답 = 이벤트                        ▼
  └────────────────────────── BoardPublisher: 잠금 안에서 seq+1, DB에서 그 객실을 다시 읽고 판정(evaluateRoom)
                                         │
화면들 ◀──STOMP /topic/branches/{id}─────┘  { type:'room', seq, room: RoomState }
```

- 저장하는 것은 사실(예약, 작업, 사진)과 결정(승인, 재청소)뿐이다. 판정은 읽을 때마다 서버가 계산한다.
- 화면 상태 = 전체 상태(snapshot) + 객실 이벤트. 객실마다 마지막으로 적용한 번호를 기억하고, 그보다 큰 이벤트만 적용한다(`live/boardState.ts`). 쓰기 응답도 같은 함수로 적용한다.
- 인증은 없다(범위 밖). 청소자는 이 기기에서 이름을 고르고, 서버는 요청의 workerId가 작업 담당자인지 확인한다.

## 0. 연결과 전체 상태

```
연결             stompjs → ws://<host>:8080/ws (하트비트 10초, 끊기면 1.5초 뒤 다시)
구독 ①           /topic/branches/b-demo        이벤트 받기 시작 (전체 상태 전까지는 모아 둠)
구독 ②           /app/branches/b-demo/board    서버가 잠금 안에서 seq와 함께 전체 상태를 읽어 한 번 답함
합치기           fromSnapshot(전체 상태) → 모아 둔 이벤트 중 seq가 큰 것만 차례로 얹음(applyBuffered)
                 서버는 ①을 처리한 뒤 ②를 처리하므로(preserveReceiveOrder) 그사이 변경이 빠지지 않는다
다시 연결        ①② 반복. 끊긴 동안 놓친 변경은 새 전체 상태가 메운다. 화면은 그동안 마지막 상태를 보임
초기화 이벤트     {type:'reset'} → 전체 상태를 다시 구독
```

## 1. 청소자: 작업 수행

```
누구세요         이 기기에 저장된 작업자가 없으면 이름 고르기 (localStorage, 못 쓰면 이번 화면만)
홈               cleanerBoard(전체 상태, 나): 지금 할 객실(입실 시각이 지난 할 일 > 하는 중 > 입실 가까운 할 일)
                 내 객실(입실 지난 할 일 → 하는 중 → 할 일 입실순 → 직전 손님 퇴실 기록 없는 할 일 → 끝낸 것), 다른 객실(입실 가까운 순, 담당자)
                 직전 손님 퇴실 기록: 받은 예약에서 화면이 계산(notCheckedOut). 시작 전 객실만, 예정 퇴실이 지났는데 기록이 없을 때
                 입실 시각은 서버가 정한 기준 예약(arrivalId). 입실 지연 객실은 제출해도 승인 전까지 그 입실을 보인다
                 다른 사람이 바꾼 객실도 실시간으로 바뀌고 잠깐 강조된다
문 앞 QR         /scan?room=r-402&src=qr → 형식 확인(parseRoomToken) → /cleaner?room=r-402&src=qr
                 (직전 손님 퇴실 기록이 없으면 바로 보내지 않고 "객실이 빈 걸 확인했나요?"를 먼저 묻는다.
                  내가 하는 중인 다른 객실의 사진이 다 찍혔으면(unsentRoom) "먼저 보낼까요?"도 묻는다.
                  "보내고 시작"이면 POST /submit으로 그 객실을 먼저 보내고 이어서 scan)
                 → (남의 객실이면 여기서 멈춤. 화면이 담당자를 이미 알아서 요청을 보내지 않는다)
                 → POST /api/rooms/r-402/scan {workerId, source}
                   서버: 객실의 현재 작업 찾기 → 담당자 확인(not-assigned / no-task) → startTask
                     assigned → in_progress, 점검표 고정(checklist), scan.startedAt
                     redo     → 새 회차: startedAt 새로, 고정본 유지, 지난 사진은 current=false
                     submitted/approved → already-submitted 거절
                 → 이벤트로 화면 반영 → 주소에서 src 지움(replaceState)
항목 촬영        카메라 버튼(capture, 앨범 버튼 없음) → captureVia(파일 시각: 2분 넘으면 file) → 긴 변 1600px JPEG로 줄임
                 → 이 기기 사진을 먼저 보여 줌(올리는 중) → 올리기 줄에 넣음(한 번에 하나)
                 → POST /api/tasks/{id}/evidence (multipart) → 서버: 사진 저장 + addEvidence(진행 중, 점검표 항목만)
                 → 이벤트 → 서버 사진이 이 기기 사진 위로 나타남
제출             빠진 사진이 있으면 "빠진 사진: N장. 그래도 보낼까요?" → POST /submit {workerId}
                 → status=submitted, scan.endedAt → 매니저 화면에 판정(누락·앨범·소요 시간)이 뜸
재청소 받음      매니저가 보낸 이벤트로 바로 바뀜: 사유를 내 언어로(t(내 언어, 'redo.'+reason)), 메모, 다시 할 항목, 지난 사진
                 → 다시 QR → 새 회차. 다시 할 항목만 찍기 칸이 열리고 나머지는 지난 사진을 "그대로" 보인다
                   (redoItemIds → PhotoPair.kept). 남은 사진 수와 빠진 사진 확인도 다시 할 항목만 센다
```

## 2. 매니저: 예외 검토

```
오늘 입실 관제   buildBoard(전체 상태, 서버 시계 기준 now) (features/manager/board.ts, 순수 함수)
                 → 지금 손댈 객실(판정 있음: 위험 → 주의 → 참고, 같은 심각도는 입실 시각순)
                   입실 예정(판정 없음, 24시간 안 입실: 입실 시각순)
                   나머지(호실순)
                 → 이벤트가 오면 그 객실 줄만 바뀌고 잠깐 강조. 남은 시간 표시는 30초마다 다시 그림
상세 보기        판정마다 규칙 이름 · 근거 · 할 일. 예약(다음 입실, 직전 손님 퇴실, 출입 안내)
                 할 일은 actionKeys(row): 청소 중인데 사진이 다 있으면 입실 위험·지연의 할 일을 "제출만 남음"으로 바꾸고,
                 같은 문구가 두 번 나오면 뒤엣것은 숨긴다
                 기록(QR 시작, 이번 회차 사진, 제출, 승인·재청소), 소요 시간 막대(기준과 빠름·느림 구간)
                 photoPairs: 고정 점검표 항목마다 기준 사진과 이번 회차 마지막 사진. 부분 재청소에서 다시 하지 않은 항목은 "지난 회차 그대로"
                 기록에는 재청소 요청 이력(redoHistory)을 모두: 사유와 다시 할 항목
결정             POST /approve → submitted만 → approved
                 POST /redo {reason, note?, itemIds} → submitted·approved → redo, 요청을 redo_requests에 덧붙임
                   (다시 할 항목 하나 이상, 점검표에 있는 항목만. 기타는 메모 필수, 다른 사유의 메모는 버림)
                 → 이벤트로 바로 반영 → 청소자 화면에도 같은 이벤트가 감
                 거절: conflict(그사이 다른 사람이 바꿈), not-submitted → "화면은 최신 상태예요"
안내 보냄        출입 안내 줄의 "보냈어요" → POST /api/reservations/{id}/guide-sent
                 → guide_sent_at이 비어 있을 때만 지금 시각으로 채움(두 번 눌러도 처음 시각) → 그 객실 다시 판정
                 → guide-not-sent가 사라지고 위 띠에서도 빠짐. 메시지를 실제로 보내는 연동은 없다
```

## 3. 시간 기반 예외 (작업 제출과 무관)

```
1분마다          FindingsTicker: 지점 판정과 기준 예약을 다시 계산해 지난번 보낸 것과 다른 객실만 이벤트로 보냄
                 - arrival-risk: 입실 임박 + 미제출 ("입실까지 45분" → 44분)
                 - arrival-overdue: 입실 시각이 지났는데 미승인 (입실 임박이 이걸로 넘어감, 제출 뒤엔 "사진 검토 전", 입실 후 6시간까지)
                 - guide-not-sent: 안내 예정 시각 경과 + 발송 기록 없음. 그날 체크인 마감(밤 12시)까지.
                   경과 시간(시) reminder가 바뀌면 그 객실을 다시 보내고 화면이 다시 강조. 매니저 화면 위 띠(guidePending)에 계속 남는다
                 - late-checkout: 체크아웃 지연 + 다음 입실 근접
                 안내 미발송·체크아웃 지연은 청소 승인과 무관하게 남는다(304: 승인됐지만 안내 미발송)
화면             숫자만 바뀐 이벤트는 적용하되 강조하지 않음(isNotable). 안내 미발송의 reminder는 예외로 강조
검토 신호        evidence-gaps, too-fast, too-slow는 제출(검토 대기) 상태에서만. 결정하면 거두고 다시 제출하면 다시 판정
                 부분 재청소 회차: 누락은 다시 할 항목만, 소요 시간은 보지 않음
```

## 4. 언어

```
청소자           저장된 선택 > navigator.languages > ko → resolveLocale. 화면 위 선택 상자로 바꾸고 이 기기에 저장
매니저           한국어 고정
문구             서버는 키와 값만 보낸다. 제목 t(locale, 'rule.'+ruleId), 내용 t(locale, reasonKey, params)
                 재청소 사유는 코드 → 청소자 언어로 번역. 기타 메모는 매니저가 쓴 말 그대로
```

## 5. 확장 지점 (구현하지 않음)

- NFC: 태그에 같은 URL(`src=nfc`)을 담으면 그대로 동작한다(시작 기록의 source만 다름).
- 서버 여러 대: seq를 DB 시퀀스로, 방송을 외부 브로커로. 지점별 토픽은 이미 나뉘어 있다.
- 사진 저장소: DB bytea → 객체 저장소 + 미리 서명한 업로드 URL. 업로드가 끝나면 지금과 같은 증빙 등록 API를 부른다.
- 리뷰·채팅 연결: 예약의 투숙 기간으로 직전 완료 작업을 찾는 귀속 규칙(VISION.md).

## 함정

- 브라우저는 HTTPS 또는 localhost에서만 카메라를 바로 연다. 그 밖에서는 파일 선택 창이 열리고, 오래된 파일은 앨범 사진으로 기록된다.
- 웹소켓 허용 출처는 localhost·127.0.0.1만 열어 두었다. 휴대폰으로 PC IP에 붙으려면 `roomproof.allowed-origins`에 추가한다.
- 촬영 시각·`capturedVia`는 우회 가능한 신호다. 확정 판정으로 쓰지 않는다.
- 매니저 화면 바탕(`.surface`)은 `overflow: clip`이어야 한다. `hidden`이면 스크롤 컨테이너가 되어, 1180px 아래에서 승인·재요청 줄(`.foot`)의 `position: sticky`가 붙지 않는다.
- 데모 데이터는 시드 시각 기준 상대 시각이다. 몇 시간 뒤 다시 열면 입실 시각이 지나 장면이 달라진다(매니저 화면이 알리고 "데모 초기화" 버튼을 둔다).
