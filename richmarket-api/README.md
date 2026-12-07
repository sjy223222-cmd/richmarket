# richmarket-api — 리치마켓 1기 MVP API 서버 골격

리치마켓 백엔드 연동 설계서(§4 회원DB · §5 결제PG · §6 알림톡 · §7 정산 · §8 ERP)의
**1기 MVP 범위**를 구현한 NestJS 골격입니다. 서비스 로직 핵심 경로(주문 생성→PG 승인→
상태 전이→구매확정 적립→정산 배치)는 실제 동작 코드이며, TODO 지점은 외부 계약 키 발급 후 채웁니다.

## 구조
```
src/
├── main.ts / app.module.ts        진입점, ValidationPipe·CORS
├── config/configuration.ts        환경설정 (PG·알림·ERP 키, 정산 정책)
├── common/guards/                 JwtAuthGuard · RolesGuard(@Roles('admin'))
├── adapters/                      외부 의존 격리 레이어(교체 시 이 파일만 수정)
│   ├── toss-payments.adapter.ts   결제 승인/취소 + Idempotency-Key
│   ├── solapi.adapter.ts          알림톡/SMS (HMAC 서명, (광고)·야간정책 위치)
│   └── erp.adapter.ts             리치 ERP 세그먼트·캠페인·전환 리포트
└── modules/
    ├── auth/        join(role 선택) · login · social · refresh 관리
    ├── users/       me · 마케팅수신동의 변경 · 익명 세그먼트 통계
    ├── sellers/     4단계 입점 신청 · 심사 상태 머신 · 계좌 실명검증 지점
    ├── products/    상품 등록(승인 판매자만) · 재고 차감(동시성 제어)
    ├── orders/      판매자별 분할 주문 · 상태 전이 · 구매확정 5% 적립
    ├── payments/    승인(서버 금액 대조) · 웹훅 서명검증 · 상태 대사
    ├── notifications/ 정보성/마케팅 템플릿 발송 · SMS 폴백 · 발송 로그
    ├── campaigns/   세그먼트 카운트 · 캠페인 발송 · 퍼널 결과
    ├── settlement/  주차별 집계 배치 · D+7 지급(멱등키) · 정산 명세
    └── admin/       입점 승인/반려 (admin 롤 전용)
db/schema.sql                     ERD DDL (19 테이블, PostgreSQL 16)
```

## 실행
```bash
cp .env.example .env            # 키 값 채우기
psql $DATABASE_URL -f db/schema.sql
npm i && npm run start:dev
```

## 1기 구현 상태
| 기능 | 상태 |
|---|---|
| 회원 가입/로그인/JWT | ✅ 구현(argon2id, refresh 회전) |
| 입점 신청/승인 상태 머신 | ✅ 구현(승인은 관리자 API) |
| 상품 등록/재고 | ✅ 구현(동시성 제어 지점 포함) |
| 주문 생성→토스 승인→paid 전이 | ✅ 구현(서버 금액 대조) |
| 웹훅 대사 | ✅ 구현(outbound_events 적재) |
| 구매확정 적립 | ✅ 구현(5% 원장) |
| 정산 배치/지급 | ✅ 골격(이체 실행부는 계약 후 TODO) |
| 알림톡 발송 | ✅ 어댑터+템플릿 체계(키 발급 후 템플릿 검수 필요) |
| 소셜로그인 실전동 | ⬜ passport-kakao/naver 전략 추가 |
| TypeORM/Prisma 승격 | ⬜ 2기 권장(현재 pg Pool 직용) |
