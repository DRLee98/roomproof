// 한국어 사전. 키의 기준이다: en, vi는 이 키를 모두 가져야 한다(타입과 테스트로 확인).
// 자리표시: {name}은 값 그대로, {name:duration}은 분을 "1시간 15분"처럼 바꿔 넣는다.
// 영어 복수형을 피하려고 개수는 "이름: {count}" 꼴로 쓴다.

export const ko = {
  // 공통
  'common.back': '뒤로',
  'common.room': '{name}호',
  'locale.ko': '한국어',
  'locale.en': 'English',
  'locale.vi': 'Tiếng Việt',

  // 객실 유형 (가정값)
  'roomType.studio': '스튜디오',
  'roomType.twin': '트윈',
  'roomType.suite': '스위트',

  // 심각도
  'severity.risk': '위험',
  'severity.warn': '주의',
  'severity.info': '참고',

  // 작업 상태
  'status.assigned': '시작 전',
  'status.in_progress': '청소 중',
  'status.submitted': '검토 대기',
  'status.approved': '승인됨',
  'status.redo': '다시 해야 함',

  // 규칙 이름 (예외 목록 제목)
  'rule.arrival-risk': '입실 위험',
  'rule.guide-not-sent': '안내 미발송',
  'rule.late-checkout': '체크아웃 지연',
  'rule.evidence-gaps': '사진 확인 필요',
  'rule.too-fast': '너무 빠름',
  'rule.too-slow': '너무 느림',

  // 규칙 결과 (Finding.reasonKey, params는 규칙이 채운다)
  'finding.arrivalRisk': '입실까지 {minutes:duration}, 아직 청소 제출 없음',
  'finding.guideNotSent': '출입 안내가 {overdueMinutes:duration} 늦어짐',
  'finding.lateCheckout': '퇴실 {overdueMinutes:duration} 지연, 다음 입실까지 {minutesUntilNext:duration}',
  'finding.evidenceMissing': '빠진 항목 사진: {count}장',
  'finding.evidenceFile': '앨범에서 올린 사진: {count}장',
  'finding.evidenceBurst': '짧은 시간에 몰아 찍은 사진: {count}장',
  'finding.tooFast': '{minutes:duration} 걸림 · 기준 {baseline:duration}',
  'finding.tooSlow': '{minutes:duration} 걸림 · 기준 {baseline:duration}',
  'finding.checklistVersion': '점검표 v{version} 기준',

  // 점검 항목 (ChecklistItem.labelKey) 과 촬영 안내 (labelKey + '.hint')
  'item.bed': '침구',
  'item.bed.hint': '모서리까지 펴고 베개 2개를 나란히',
  'item.bath': '욕실 세면대',
  'item.bath.hint': '세면대와 거울에 물자국 없이',
  'item.towel': '수건 · 어메니티',
  'item.towel.hint': '큰 수건 2 · 작은 수건 2 · 어메니티 1세트',
  'item.floor': '입구 · 바닥',
  'item.floor.hint': '머리카락과 쓰레기 없이, 신발장 안까지',
  'item.trash': '쓰레기통',
  'item.trash.hint': '비우고 새 봉투로',
  'item.fridge': '냉장고',
  'item.fridge.hint': '비우고 안쪽까지 닦기',

  // 재청소 사유 (RedoReason)
  'redo.bedding_wrinkle': '침구 주름 · 정리',
  'redo.bathroom_wet': '욕실 물기 · 물자국',
  'redo.hair_found': '머리카락',
  'redo.odor': '냄새',
  'redo.trash_left': '쓰레기 남음',
  'redo.amenity_missing': '수건 · 어메니티 부족',
  'redo.dust': '먼지',
  'redo.other': '기타',

  // 청소자 화면
  'worker.today': '오늘 작업',
  'worker.roomsLeft': '남은 내 객실: {count}개',
  'worker.allDone': '내 객실은 다 끝냈어요',
  'worker.nextRoom': '지금 할 객실',
  'worker.checkInIn': '{time} 입실까지 {minutes:duration}',
  'worker.noCheckIn': '오늘 입실 없음',
  'worker.scanToStart': '문 앞 QR 찍고 시작하기',
  'worker.scanFailed': '이 QR은 객실 코드가 아니에요. 문 앞 QR을 다시 찍어 주세요',
  'worker.elapsed': '{minutes:duration}째',
  'worker.photoGuide': '기준 사진과 같은 자리에서 같은 방향으로 찍어 주세요',
  'worker.reference': '기준 사진',
  'worker.takePhoto': '찍기',
  'worker.retake': '다시 찍기',
  'worker.photosLeft': '남은 사진: {count}장',
  'worker.submit': '점검 결과 보내기',
  'worker.submitted': '보냈어요. 매니저가 사진을 확인해요',
  'worker.redoTitle': '다시 해 달라는 요청이 왔어요',
  'worker.redoReason': '이유: {reason}',

  // 매니저 화면
  'manager.title': '오늘 입실 관제',
  'manager.order': '예외 먼저 · 입실 시각순',
  'manager.noExceptions': '지금 손댈 객실이 없어요',
  'manager.checkInAt': '{time} 입실',
  'manager.noCheckIn': '오늘 입실 없음',
  'manager.filterAll': '전체 {count}',
  'manager.compare': '기준 사진과 비교',
  'manager.duration': '걸린 시간',
  'manager.approve': '승인',
  'manager.requestRedo': '다시 해 달라고 하기',
  'manager.pickReason': '다시 요청하려면 이유를 하나 골라 주세요',
  'manager.approved': '승인했어요. 이 객실은 목록에서 빠져요',
  'manager.redoSent': '{room}에 보냈어요. 작업자 화면에는 그 사람 언어로 이유가 보여요',

  // 매니저 화면: 묶음, 상세, 결정
  'manager.sectionAttention': '지금 손댈 객실',
  'manager.sectionArriving': '입실 예정',
  'manager.sectionQuiet': '24시간 안 입실 없음',
  'manager.summary': '24시간 안 입실 {arriving} · 손댈 객실 {attention} · 검토 대기 {review}',
  'manager.minutesLeft': '{minutes:duration} 남음',
  'manager.nextCheckIn': '다음 입실',
  'manager.previousGuest': '직전 손님',
  'manager.leftAt': '{time} 퇴실',
  'manager.notLeft': '퇴실 기록 없음 · 예정 {time}',
  'manager.guide': '출입 안내',
  'manager.guideSent': '{time} 보냄',
  'manager.guideNotSent': '안 보냄 · 예정 {time}',
  'manager.timeline': '기록',
  'manager.started': 'QR 찍고 시작',
  'manager.photosTaken': '사진: {count}장',
  'manager.submittedEvent': '제출',
  'manager.approvedEvent': '승인',
  'manager.redoEvent': '재청소 요청 · {reason}',
  'manager.noTask': '오늘 청소 작업이 없어요',
  'manager.noPhoto': '사진 없음',
  'manager.fromFile': '앨범',
  'manager.notePlaceholder': '무엇을 다시 해야 하는지 적어 주세요',
  'manager.noteRequired': '기타를 고르면 내용을 적어 주세요',
  'manager.reset': '데모 초기화',
  'manager.staleSeed': '데모 데이터가 {time} 기준이라 입실 시각이 지났을 수 있어요',
  'manager.unassigned': '맡은 사람 없음',
  'manager.loading': '불러오는 중',
  'manager.memoryFallback': '이 브라우저에서는 저장소를 열 수 없어 임시로 보여 줘요. 새로고침하면 처음으로 돌아가요',
  'manager.withinBaseline': '기준 안',
  'manager.baseline': '기준 {baseline:duration}',
  'manager.whatToDo': '할 일',
  'manager.branch': '데모 숙소',
  'manager.team': '오늘 작업자',
  'manager.teamProgress': '{done}/{total} 끝',
  'manager.taken': '이번 사진',
  'manager.moreFindings': '{title} 외 {count}건',
  'manager.reservation': '예약',
  'manager.storageFailed': '저장소를 읽거나 쓰지 못했어요. 새로고침해 주세요',
  'manager.roomList': '객실 목록',
  'action.arrival-risk': '담당자에게 남은 항목을 묻거나, 손이 빈 작업자를 붙이세요',
  'action.guide-not-sent': '손님에게 출입 안내를 직접 보내세요. 메시지 연동은 이 데모의 범위 밖이에요',
  'action.late-checkout': '투숙객이 나갔는지 확인하고, 청소 담당과 다음 손님 입실 시각을 조율하세요',
  'action.evidence-gaps': '빠지거나 앨범에서 올린 사진을 기준 사진과 비교하고, 필요하면 다시 요청하세요',
  'action.too-fast': '사진을 기준과 하나씩 비교하세요. 빠르게 잘 끝낸 경우도 있어요',
  'action.too-slow': '늦어진 이유를 물어보세요. 객실 상태나 일손 문제일 수 있어요',

  // 설정
  'settings.title': '설정',
  'settings.language': '언어',
  'settings.languageNote': '점검 항목, 촬영 안내, 다시 하기 이유가 이 언어로 보여요',
} as const

export type MessageKey = keyof typeof ko
export type Messages = { readonly [K in MessageKey]: string }
