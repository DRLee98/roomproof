# DATA-FLOW — 데이터 흐름

상태: **도메인 구현 완료, UI 구현 전**. 화면 흐름은 설계 기준이며 구현 후 실제 흐름으로 덮어쓴다.

## 공통 패턴

- 저장소 접근은 `Repository` 인터페이스로만 한다. 구현체는 브라우저 IndexedDB(현장 사진은 Blob, 시드 사진은 `public/seed` 주소)와 메모리(테스트, 서버 렌더링).
- 규칙 결과는 저장하지 않고 화면을 열 때마다 다시 계산한다. 저장하는 것은 사실(예약, 작업, 사진)과 결정(승인, 재청소)뿐이다.
- 데모 시작: 저장소가 비어 있으면 `replaceAll(buildSeed(now))`. 시연 중 "데모 초기화"도 같은 호출이다.
- 규칙 평가는 순수 함수다. 입력(`EvalContext`)에 현재 시각을 포함해 호출하고, 결과(`Finding[]`)를 저장소에 저장한다.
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
오늘 입실 관제   listRooms(branch) → listReservations(roomIds) + listTasks() + getTemplate(type)
                 → 객실마다 evaluateRoom({now, room, task, template, reservations, config}) → Finding[]
                   (사진 누락은 task.checklist 기준. template은 고정본이 없는 예전 작업용)
                 → 예외 있는 객실 먼저, 그 안에서 입실 시각순
상세 보기        getPhoto(photoId) → blob이면 객체 URL, url이면 그대로. 기준 사진과 나란히, 소요 시간, QR 시각
결정             승인 → status=approved
                 재청소 요청 → status=redo + RedoReason 코드 → 청소자 화면에 번역된 사유 표시
```

## 3. 시간 기반 예외 (작업 제출과 무관)

```
주기적 재평가    화면 진입·새로고침 시 모든 객실에 대해 evaluateRoom 실행
                 - arrival-risk: 입실 임박 + 미제출
                 - guide-not-sent: 안내 예정 시각 경과 + 발송 기록 없음
                 - late-checkout: 체크아웃 지연 + 다음 입실 근접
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
