# DATA-FLOW — 데이터 흐름

상태: **도메인·저장소·매니저 화면 구현 완료, 청소자 화면 구현 전**. 1절(청소자)은 설계 기준이고, 2·3절(매니저)은 구현된 흐름이다.

## 공통 패턴

- 저장소 접근은 `Repository` 인터페이스로만 한다. 구현체는 브라우저 IndexedDB(현장 사진은 Blob, 시드 사진은 `public/seed` 주소)와 메모리(테스트, 서버 렌더링).
- 규칙 결과는 저장하지 않고 화면을 열 때마다 다시 계산한다. 저장하는 것은 사실(예약, 작업, 사진)과 결정(승인, 재청소)뿐이다.
- 데모 시작: 앱 시작 지점(`features/RepositoryProvider` → `data/open.ts`)이 IndexedDB를 열고, 비어 있으면 `replaceAll(buildSeed(now))`. 매니저 화면의 "데모 초기화"도 같은 호출이다. IndexedDB를 열 수 없거나 시드를 넣다 실패하면 메모리 저장소로 대신하고 화면에 알린다. 쓰는 중 실패(연결 끊김 등)는 화면에 "새로고침해 주세요"로 알린다.
- 규칙 평가는 순수 함수다. 입력(`EvalContext`)에 현재 시각을 포함해 호출하고, 결과(`Finding[]`)는 화면에서만 쓴다.
- 인가·인증은 없다(과제 범위 밖). 청소자/매니저는 화면(라우트)으로 구분한다.
- 언어는 쿠키에 저장하고 `resolveLocale`로 결정한다.

## 1. 청소자: 작업 수행

```
작업 목록 조회   Repository.listTasks({workerId}) → 내 작업(객실, 상태)
객실 QR 스캔     카메라로 QR 읽기 → parseRoomToken(url) → {roomId, source}
                 → Repository.getTemplate(room.type)
                 → startTask(task, {source, template, now}) → scan 시작 시각 + 점검표 고정(checklist), status=in_progress
                   (다시 찍으면 처음 시각과 고정본 유지) → saveTask
점검표 표시      task.checklist.items → 항목 + 기준 사진 (t(locale,labelKey))
항목별 촬영      getUserMedia 촬영 → savePhoto(blob) → Evidence{itemId, photoId, capturedAt, capturedVia:'live'}
제출             task.scan.endedAt, status=submitted → saveTask
평가             저장하지 않음. 매니저 화면이 열릴 때 evaluateRoom으로 계산 (아래 2)
```

## 2. 매니저: 예외 검토

```
오늘 입실 관제   loadSnapshot: listRooms(branch) → listReservations(roomIds) + listTasks() + getTemplate(유형별) + listWorkers
                 → buildBoard({now, ...}) (features/manager/board.ts, 순수 함수)
                   객실마다 현재 작업(시작 전 새 작업 > 가장 늦게 시작한 작업)을 골라 evaluateRoom → Finding[]
                   (사진 누락은 task.checklist 기준. template은 고정본이 없는 예전 작업용)
                 → 세 묶음: 지금 손댈 객실(예외 있음: 위험 → 주의 → 참고, 같은 심각도는 입실 시각순)
                            입실 예정(예외 없음, 24시간 안 입실: 입실 시각순)
                            나머지(호실순)
                 → now는 1분마다 갱신. 저장소는 그대로 두고 판정만 다시 계산
상세 보기        예외마다 규칙 이름 · 근거 · 할 일
                 예약(다음 입실, 직전 손님 퇴실, 출입 안내), 기록(QR 시작, 사진, 제출, 승인·재청소), 소요 시간 막대
                 photoPairs(task, template): 고정 점검표 항목마다 기준 사진과 마지막 사진
                 getPhoto(photoId) → blob이면 객체 URL(화면에서 빠질 때 해제), url이면 그대로
결정             approveTask(task, now): submitted만 → status=approved, approvedAt
                 requestRedo(task, {reason, note?, now}): submitted·approved → status=redo + RedoReason 코드
                   (기타는 메모 필수, 다른 사유의 메모는 버림. 승인 뒤 재청소면 approvedAt 삭제)
                 → saveTask → 다시 읽어 판정 갱신 → 청소자 화면에 번역된 사유 표시(청소자 화면 구현 후)
```

## 3. 시간 기반 예외 (작업 제출과 무관)

```
주기적 재평가    화면 진입, 저장 직후, 그리고 1분마다 모든 객실에 대해 evaluateRoom 실행
                 - arrival-risk: 입실 임박 + 미제출
                 - guide-not-sent: 안내 예정 시각 경과 + 발송 기록 없음
                 - late-checkout: 체크아웃 지연 + 다음 입실 근접
                 이 셋은 청소 승인과 무관하게 남는다(304: 승인됐지만 안내 미발송).
검토 신호        evidence-gaps, too-fast, too-slow는 제출(검토 대기) 상태에서만 낸다.
                 승인하거나 재청소를 보내면 매니저가 이미 본 것이라 거두고, 다시 제출하면 다시 판정한다.
```

## 4. 언어 결정

```
요청/로드        saved(cookie) , deviceLangs(navigator.languages) → resolveLocale → Locale
수동 변경        선택 → cookie 저장 → 화면 갱신
문구 조회        t(locale, key, params) → 고른 언어에 없거나 비면 ko, ko에도 없으면 키 그대로
                 예외 목록: 제목 t(locale, 'rule.'+ruleId), 내용 t(locale, reasonKey, params)
                 재청소 사유: 매니저는 RedoReason 코드만 저장 → 청소자 화면이 t(청소자 언어, 'redo.'+reason)
```

## 5. 확장 지점 (구현하지 않음)

- NFC: 태그에 같은 URL을 담으면 `parseRoomToken`이 `source='nfc'`로 기록. 코드 변경 없음.
- 리뷰·채팅 연결: Reservation의 투숙 기간으로 직전 완료 작업을 찾는 귀속 규칙(VISION.md).
- 실서비스: Repository 구현체만 API 클라이언트로 교체.

## 함정

- 브라우저 카메라는 HTTPS 또는 localhost에서만 동작한다.
- IndexedDB는 같은 브라우저 안에서만 공유된다. 청소자/매니저 화면은 한 브라우저에서 번갈아 시연한다.
- 촬영 간격·`capturedVia`는 우회 가능한 신호다. 확정 판정으로 쓰지 않는다.
