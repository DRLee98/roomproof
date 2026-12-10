# RESEARCH — 문제 정의의 근거

조사일: 2026-12-10. 공개 자료만 사용했다. 핸디즈 내부 시스템·데이터는 확인하지 못했다.
수치와 사례는 출처 요약이며, 후기는 표본일 뿐 통계가 아니다.

## 1. 핸디즈는 어떤 회사인가

- 2016년 설립, 서울 서초 기반. 2015년 에어비앤비 호스트를 위한 청소·세탁 대행 플랫폼으로 출발해 레지던스 호텔 운영사로 성장했다.
- 브랜드: 어반스테이, 르컬렉티브, 플라트(PLOTT). 소유자에게 객실을 위탁받아 운영하는 모델.
- 2025년: 매출 770억 원(전년 대비 6.2% 증가), 당기순이익 20억 원(창업 후 첫 흑자), EBITDA 43억 원. 27개 지점, 3,700객실. 자체 앱 매출 75억 원(두 배 이상), B2B 매출 43% 증가.
- 자체 PMS 개발(약 50억 원 투입), AI 가격 책정(스마트 프라이싱 2.0). 150객실 기준 일반 호텔 25명 vs 핸디즈 5명이라고 설명.
- 대표는 "부동산 운영 OS"를 목표로 한다고 밝힘.
- 지금은 외형 확대보다 수익 구조 개선 단계 (객실 수는 유지하면서 판매 구조 개선).
- 채용 공고(소프트웨어 엔지니어): 운영 중인 PMS와 유저 서비스의 문제를 찾아 과제로 구조화하고, 수기·확인 업무와 운영 병목을 줄이는 기능·자동화를 설계·구현. 기술 스택은 Kotlin/Spring, Next.js, AWS/GCP/Vercel, Python 등. 과제 전형은 문제 정의, 범위 판단, AI 활용·검토 과정을 함께 평가.

## 2. 핸디즈 이용 후기에서 반복되는 문제 (표본)

트립닷컴·NOL 후기 페이지(명동, 익선, 남포BIFF, 속초등대해변, 해운대역, 서면, 송도달빛공원 등)에서 확인한 패턴.

| 유형 | 내용 |
|---|---|
| 청소 품질 | 옷장 머리카락, 냉장고 냄새, 전기포트 속 물, 화장실 청결 등 지점을 가리지 않고 반복. 숙소 답변도 비슷한 사과 문구가 반복됨 |
| 체크인 안내 실패 | 속초 지점에서 안내 메시지가 정상 발송되지 않아 입실에 불편, 숙소가 인정 |
| 비대면 응대 | 문제 발생 시 채팅만 가능, 직원 부재로 답변 대기 |
| 장기 투숙 | 숙박 중 청소와 비품 교체가 없어 불편(정책 이슈일 수 있음) |
| 긍정 | 셀프 체크인 자체는 대체로 호평, 앱 평점 높음 |

운영 방식 참고: 객실 정보는 체크인 당일 정오에 안내, 체크인 시간 전에는 도어락이 작동하지 않음, 모바일 프론트 운영시간 제한.
확인하지 못한 것: 청소 세부 운영(배정, 주기, 품질 관리), 객실 상태 관리 기능, 안내 자동 발송 방식.

## 3. 숙박 시장 일반 문제

- 숙박앱 중복예약 피해 접수가 2020년 73건 → 2024년 307건(4.2배). 원인은 전화·현장 예약의 앱 미반영, 앱 간 미연동.
- 오버부킹 취소, 환불 분쟁(온라인 숙박 예약 피해 중 '환불 불가 상품' 분쟁 44.3%), 최근 3년 숙박업체 피해구제 신청 5,517건.
- 시민단체가 숙박앱 5곳의 불공정약관을 공정위에 심사청구(2026-07).
- 정부는 숙박업법 제정과 공유숙박·생활형 숙박시설 관리감독 강화를 추진. 생활형 숙박시설 1객실 소유자도 운영할 길이 열리는 규제 완화 진행.
- 업계 PMS 벤더 글(편향 주의): 객실 상태가 종이·무전기·화이트보드에 흩어지면 체크인 시간대에 한계가 드러나고, "점검 중 → 준비 완료" 전환에서 체크인 지연이 많이 발생.

## 4. 청소 인력 구성

국적별 통계는 찾지 못했다. 비자·제도 기준:
- 중국·구소련 동포: H-2에서 F-4로 통합 중(2026-02-12부터 H-2 신규 발급 중단).
- E-9: 호텔·콘도업 청소원 시범 허용(서울·부산·강원·제주, 사업장별 최대 25명), 청소 도급업체의 1:1 전속계약 조건 폐지.
- F-2, F-5, F-6 소지자와 단기 체류자도 공고에 나타남. 한국어 무관을 내세운 공고 존재.
- 도급·파견 형태가 많아 보임 (수도권 40개 이상 호텔을 맡는 도급업체가 150명 이상 하우스키퍼를 모집, 객실당 단가 지급).
- 불확실: F-4의 청소 직종 허용 여부는 출처마다 상충. 단정하지 않는다.
- 근거 상당수가 채용 플랫폼 글이라 판매 목적이 섞여 있다.

→ 언어가 하나로 정해지지 않으므로 "언어 수"보다 "추가가 쉬운 구조 + 사진 중심 점검표"를 설계 원칙으로 삼는다. 데모 언어는 한국어/영어/베트남어.

## 5. 문제 정의 도출

1. 후기상 청소 불만이 지점과 무관하게 반복된다 → 시스템상 "완료"와 실제 품질의 간극.
2. 핸디즈는 자체 PMS와 청소 대행 출신 역량이 있어 "상태 관리 기능 부재"가 원인일 가능성은 낮다 → 상태 표시가 아니라 예외 감지.
3. 체크인 안내 미발송 같은 실패는 객실이 준비돼도 입실을 막는다 → 같은 점검 흐름에 포함.
4. 무인 운영이라 사람이 현장에서 확인하기 어렵다 → 사진·시각 같은 객관 증거를 청소 시점에 남긴다.
5. 인력 구성이 다양하고 도급 구조일 수 있다 → 개인 순위 대신 증거·이상치 기반, 사진 중심의 다국어 점검표.

## 6. 한계

- 공개 후기 표본이며 핸디즈 내부 지표와 다를 수 있다.
- 규칙 임계값과 기준 소요 시간은 가정값이다.
- 인력 구성은 비자 제도와 공고에서 추정했다.

## 7. 출처

회사·공고
- https://www.wanted.co.kr/company/2217
- https://career.rememberapp.co.kr/job/posting/340158
- https://careers.handys.co.kr
- https://www.mt.co.kr/future/2026/03/26/2026032611031220842
- https://www.asiatoday.co.kr/kn/view.php?key=20260203001037215
- https://v.daum.net/v/20250828161737279?f=p
- https://byline.network/2024/06/cto1/
- https://www.venturesquare.net/?p=1080873

이용 후기
- https://kr.trip.com/hotels/seoul-hotel-detail-109247588/urbanstay-boutique-ikseon/review.html
- https://kr.trip.com/hotels/busan-hotel-detail-108840703/urbanstay-boutique-nampo-biff/review.html
- https://kr.trip.com/hotels/sokcho-si-hotel-detail-96282834/urbanstay-sokcho-deungdae-beach/review.html
- https://kr.trip.com/hotels/busan-hotel-detail-122906974/urbanstay-haeundae-station/review.html
- https://kr.trip.com/hotels/busan-hotel-detail-70411050/urbanstay-the-central/review.html
- https://nol.yanolja.com/stay/domestic/1000112780

시장·제도
- https://www.ytn.co.kr/_ln/0102_202506181122277575
- https://www.heraldk.com/article/2026082116452802642
- https://www.khan.co.kr/article/202606191611001/amp
- https://peoplepower21.org/stablelife/2026249
- https://biz.sbs.co.kr/amp/article/20000320537
- https://www.ytn.co.kr/_ln/0102_202601051150198663
- https://www.smartorder.ai/resources/ko/blog/hotel-housekeeping-automation-pms-ko/ (PMS 벤더 글)

인력
- https://www.moj.go.kr/bbs/moj/182/462187/download.do
- https://www.easylaw.go.kr/CSA/template/hwp/csm/2042/2-2-2-5/parsed/content.view.html
- https://www.etoday.co.kr/news/view/2493783
- https://biz.sbs.co.kr/amp/article/20000164510
- https://kowork.kr/post/8685
- https://mykoreawork.com/ko/blog/incheon-hotel-resort-foreign-worker-2026 (채용 플랫폼 글)
