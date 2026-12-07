# 리치마켓 (RichMarket) 🛒

네이버쇼핑·쿠팡 스타일의 **풀사이클 오픈마켓 플랫폼** 데모 프로젝트입니다.
단일 HTML 프론트엔드 + NestJS + PostgreSQL 백엔드로 구성되어 있습니다.

> ⚠️ 학습·데모 목적 프로젝트입니다. 실서비스 운영 시 통신판매중개 계약, 개인정보 처리, 결제 PG 심사 등 관련 규정 검토가 필요합니다.

## 주요 기능

| 영역 | 기능 |
|------|------|
| 쇼핑몰 | 카테고리·검색·정렬·필터, 장바구니, 주문, 리뷰, 찜 |
| AI 기능 | AI 쇼핑검색(의도 파싱), AI 피팅룸(실측 11항목·사이즈 추천), AI 요리(레시피→재료→추천주문), AI 고객센터(의도 분기 상담) |
| 배달앱 | 가게 목록, 메뉴 담기, 최소주문 검증, 5단계 GPS 트래킹 |
| 특관 | 창고대방출, 소비기한 임박, 중고거래, 제조사 직거래, 시제품 랩, 골드박스 특가 |
| 마케팅 | 쿠폰 대장간(생성 5개/일 제한·다운로드 코드), 쇼핑라이브, DB마케팅, 알림톡 템플릿 |
| 광고 | 유료 상단노출(선충전 잔액제·최소 5만원) — 랭킹/직거래/시제품랩/골드박스 |
| 신규 노출 | 오늘의 제품(전시순 노출), 신규판매자 24시간 무상 상단노출 |
| 판매자 | 입점 신청→승인, 상품관리, 주문관리, 정산, 쿠폰, 광고 |

## 기술 스택
- **Frontend**: 순수 HTML/CSS/JS 단일 파일 (`index.html`, ~320KB)
- **Backend**: NestJS 10 + PostgreSQL (pg)
- **Auth**: JWT (access + refresh)

## 시작하기

### 1. 데이터베이스
```bash
sudo -u postgres psql -c "CREATE USER richmarket WITH PASSWORD 'richmarket';"
sudo -u postgres psql -c "CREATE DATABASE richmarket OWNER richmarket;"
psql -U richmarket -d richmarket -f richmarket-api/db/schema.sql
```

### 2. 백엔드
```bash
cd richmarket-api
cp .env.example .env        # 값은 자유롭게 (데모 기본값 동작)
npm install
npm run start:dev           # http://localhost:3000
```

### 3. 프론트엔드
`index.html` 을 브라우저로 열기만 하면 됩니다 (별도 빌드 없음).
백엔드 없이도 데모 데이터로 동작하며, 백엔드가 켜져 있으면 실데이터를 사용합니다.

## 데모 계정
| 계정 | 비밀번호 | 역할 |
|------|---------|------|
| user@demo | 1234 | 구매자 |
| seller@demo | 1234 | 판매자 (승인완료) |
| admin@demo | 1234 | 관리자 |

## 디렉터리 구조
```
├── index.html              # 프론트엔드 (단일 파일 SPA)
└── richmarket-api/
    ├── db/schema.sql       # 전체 스키마
    ├── src/modules/        # auth, products, orders, delivery, avatar(피팅룸),
    │                       # special(창고/임박/중고/AI요리), coupon, support,
    │                       # discovery(검색·오늘의제품), ads(상단노출 광고) ...
    └── .env.example
```

## API 개요
`/api/v1/` 하단: `auth` `products` `orders` `delivery` `avatars` `coupons` `support` `discovery/today` `discovery/trending` `ads/charge|bid|live` `shipping/track/:orderId`

## 라이선스
[MIT](./LICENSE)
