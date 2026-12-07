-- =====================================================================
--  리치마켓 1기 MVP ERD 스키마 (PostgreSQL 16)
--  설계서: 리치마켓 백엔드 연동 설계서 v1.0 §4 회원 DB · §5 결제 · §7 정산 · §8 ERP
--  원칙: 금액은 BIGINT(원 단위 정수) · 모든 상태는 명시적 enum · 외부 응답은 outbound_events 기록
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─────────────────────────── 1. 회원 도메인 ───────────────────────────
CREATE TABLE users (
  id              BIGSERIAL PRIMARY KEY,
  email           CITEXT UNIQUE NOT NULL,               -- CITEXT: 대소문자 비구분
  password_hash   TEXT,                                 -- argon2id (소셜 가입만이면 NULL)
  name            TEXT NOT NULL,
  phone           TEXT,
  role            TEXT NOT NULL DEFAULT 'user'
                  CHECK (role IN ('user','seller','admin')),
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','dormant','withdrawn','banned')),
  marketing_agree BOOLEAN NOT NULL DEFAULT FALSE,       -- 알림톡 마케팅 발송 법적 근거
  agree_at        TIMESTAMPTZ,                          -- 동의 시각 별도 기록
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (                            -- 세그먼트용 프로필(익명 통계만 노출)
  user_id   BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  gender    TEXT CHECK (gender IN ('male','female')),
  age_band  TEXT,                                       -- '20대','30대',...
  region    TEXT                                        -- '서울','경기',...
);

CREATE TABLE social_accounts (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL CHECK (provider IN ('kakao','naver','google')),
  provider_uid TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_uid)
);

CREATE TABLE refresh_tokens (                           -- 회전식 refresh(원문 미저장, sha256)
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, token_hash)
);
CREATE INDEX idx_refresh_expiry ON refresh_tokens (expires_at);

-- ─────────────────────────── 2. 판매자 도메인 ───────────────────────────
CREATE TABLE sellers (
  id               BIGSERIAL PRIMARY KEY,
  user_id          BIGINT UNIQUE NOT NULL REFERENCES users(id),
  store_name       TEXT NOT NULL,
  biz_no           TEXT UNIQUE NOT NULL,                -- 사업자등록번호
  uptae            TEXT,                                -- 업태/종목
  cats             TEXT[] NOT NULL DEFAULT '{}',        -- 판매 카테고리 ids
  intro            TEXT,
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','pending','approved','rejected','suspended')),
  commissioned_rate NUMERIC(5,4) NOT NULL DEFAULT 0.1000,  -- 수수료 10%
  cycle            TEXT NOT NULL DEFAULT 'weekly_d7',      -- weekly_d7 | monthly_d10
  erp_linked       BOOLEAN NOT NULL DEFAULT FALSE,          -- 리치 ERP 연동
  erp_api_key_hash TEXT,                                    -- ERP 발급 키 해시
  applied_at       TIMESTAMPTZ,
  approved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE seller_docs (                              -- 입점 증빙 서류
  id          BIGSERIAL PRIMARY KEY,
  seller_id   BIGINT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('biz_license','mail_order_cert','bankbook')),
  file_url    TEXT NOT NULL,                            -- S3 URL
  verified_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE seller_bank_accounts (                     -- 정산 지급 계좌(암호화 컬럼)
  id         BIGSERIAL PRIMARY KEY,
  seller_id  BIGINT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  bank       TEXT NOT NULL,
  bank_no    BYTEA NOT NULL,                            -- 암호화 저장(pgcrypto)
  holder     TEXT NOT NULL,                             -- 예금주(실명검증 대상)
  verified   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── 3. 상품 도메인 ───────────────────────────
CREATE TABLE products (
  id            BIGSERIAL PRIMARY KEY,
  seller_id     BIGINT REFERENCES sellers(id),          -- NULL = 리치마켓 공식(직영) 상품
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,
  price         BIGINT NOT NULL,                        -- 판매가(원, 정수)
  list_price    BIGINT NOT NULL,                        -- 정가
  discount_rate INT NOT NULL,
  shipping_fee  BIGINT NOT NULL DEFAULT 3000,
  stock         INT NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'on_sale'
                CHECK (status IN ('on_sale','hidden','deleted')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_cat ON products (category, status);

CREATE TABLE product_options (
  id          BIGSERIAL PRIMARY KEY,
  product_id  BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  extra_price BIGINT NOT NULL DEFAULT 0,
  stock       INT NOT NULL DEFAULT 0
);

-- ─────────────────────────── 4. 주문/결제 도메인 ───────────────────────────
CREATE TABLE orders (
  id           BIGSERIAL PRIMARY KEY,
  order_no     TEXT UNIQUE NOT NULL,                    -- 'RM2026...'
  buyer_id     BIGINT NOT NULL REFERENCES users(id),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','paid','preparing','shipped','delivered','confirmed','canceled')),
  total        BIGINT NOT NULL,
  shipping_fee BIGINT NOT NULL,
  paid_at      TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,                             -- 구매확정 → 정산 대상 편입
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_buyer ON orders (buyer_id, created_at DESC);
-- 배송완료 후 7일 자동구매확정 배치용
CREATE INDEX idx_orders_autocfm ON orders (status, delivered_at) WHERE status = 'delivered';
ALTER TABLE orders ADD COLUMN delivered_at TIMESTAMPTZ;

CREATE TABLE order_items (
  id            BIGSERIAL PRIMARY KEY,
  order_id      BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seller_id     BIGINT NOT NULL REFERENCES sellers(id),
  product_id    BIGINT NOT NULL REFERENCES products(id),
  name_snapshot TEXT NOT NULL,                          -- 주문 시점 스냅샷(가격변경 영향 차단)
  price_snapshot BIGINT NOT NULL,
  qty           INT NOT NULL CHECK (qty > 0),
  option_json   JSONB
);
CREATE INDEX idx_items_seller ON order_items (seller_id);

CREATE TABLE payments (
  id          BIGSERIAL PRIMARY KEY,
  order_id    BIGINT UNIQUE NOT NULL REFERENCES orders(id),
  pg_provider TEXT NOT NULL DEFAULT 'toss',
  pg_tid      TEXT UNIQUE NOT NULL,                     -- PG 원거래 키(대사 기준점)
  amount      BIGINT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('ready','paid','canceled','refunded')),
  paid_at     TIMESTAMPTZ
);

CREATE TABLE payment_webhook_events (                   -- 모든 웹훅 원문 보관(대사/감사)
  id          BIGSERIAL PRIMARY KEY,
  provider    TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  payload     JSONB NOT NULL,
  processed   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── 5. 적립/쿠폰 ───────────────────────────
CREATE TABLE points_ledger (                            -- 적립금 원장(가감 모두 원장 기록)
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id),
  type         TEXT NOT NULL CHECK (type IN ('earn','use','expire')),
  amount       BIGINT NOT NULL,
  reason       TEXT NOT NULL,
  ref_order_id BIGINT REFERENCES orders(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE coupons (
  id           BIGSERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('rate','amount','free_shipping')),
  value        BIGINT NOT NULL,                         -- rate: %, amount: 원
  min_order    BIGINT NOT NULL DEFAULT 0,
  valid_until  TIMESTAMPTZ NOT NULL,
  max_issued   INT                                      -- NULL = 무제한(선착순이면 Redis 카운터)
);

CREATE TABLE user_coupons (
  id           BIGSERIAL PRIMARY KEY,
  coupon_id    BIGINT NOT NULL REFERENCES coupons(id),
  user_id      BIGINT NOT NULL REFERENCES users(id),
  used_at      TIMESTAMPTZ,
  ref_order_id BIGINT REFERENCES orders(id),
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, user_id)
);

-- ─────────────────────────── 6. 정산 도메인 (설계서 7장) ───────────────────────────
CREATE TABLE settlement_rows (
  id               BIGSERIAL PRIMARY KEY,
  seller_id        BIGINT NOT NULL REFERENCES sellers(id),
  year             INT NOT NULL,
  week             INT NOT NULL,                        -- ISO 주차
  gross            BIGINT NOT NULL DEFAULT 0,           -- 총 판매금액
  fee              BIGINT NOT NULL DEFAULT 0,           -- 수수료(10%)
  refund_deduction BIGINT NOT NULL DEFAULT 0,           -- 반품/취소 차감
  net_payable      BIGINT NOT NULL DEFAULT 0,           -- 실 지급예정금
  status           TEXT NOT NULL DEFAULT 'aggregating'
                   CHECK (status IN ('aggregating','scheduled','paid')),
  payout_date      DATE,                                -- D+7 지급예정일
  paid_at          TIMESTAMPTZ,
  payout_ref       TEXT,                                -- 멱등키(이중지급 방지)
  locked_at        TIMESTAMPTZ,
  UNIQUE (seller_id, year, week)
);

CREATE TABLE settlement_adjustments (                   -- 정산 이후 취소 → 차기 주차 차감
  id           BIGSERIAL PRIMARY KEY,
  seller_id    BIGINT NOT NULL REFERENCES sellers(id),
  amount       BIGINT NOT NULL,                         -- 음수 = 차감
  reason       TEXT NOT NULL,
  ref_order_id BIGINT REFERENCES orders(id),
  applied_week TEXT,                                    -- 차감 반영된 주차
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── 7. DB마케팅 (설계서 8장) ───────────────────────────
CREATE TABLE campaigns (
  id              BIGSERIAL PRIMARY KEY,
  seller_id       BIGINT NOT NULL REFERENCES sellers(id),
  name            TEXT NOT NULL,
  channel         TEXT NOT NULL CHECK (channel IN ('alimtalk','sms','email')),
  template_id     TEXT NOT NULL,
  segment_json    JSONB NOT NULL,                       -- 연령/성별/지역/카테고리 조건
  message         TEXT NOT NULL,
  erp_campaign_id TEXT,                                 -- ERP 발송 결과 키
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','sent','done','failed')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE campaign_results (                         -- 퍼널 지표(발송→오픈→클릭→주문)
  id           BIGSERIAL PRIMARY KEY,
  campaign_id  BIGINT NOT NULL UNIQUE REFERENCES campaigns(id) ON DELETE CASCADE,
  seller_id    BIGINT NOT NULL REFERENCES sellers(id),
  target       INT NOT NULL,
  opened       INT NOT NULL DEFAULT 0,
  clicked      INT NOT NULL DEFAULT 0,
  orders_cnt   INT NOT NULL DEFAULT 0,
  revenue      BIGINT NOT NULL DEFAULT 0,
  optout_cnt   INT NOT NULL DEFAULT 0,
  cost         BIGINT NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── 8. 알림/외부 호출 감사 ───────────────────────────
CREATE TABLE notifications_log (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT REFERENCES users(id),
  template_id  TEXT NOT NULL,
  channel      TEXT NOT NULL,
  is_marketing BOOLEAN NOT NULL DEFAULT FALSE,
  campaign_id  BIGINT REFERENCES campaigns(id),
  status       TEXT NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued','sent','failed','fallback_sms')),
  sent_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notif_campaign ON notifications_log (campaign_id);

CREATE TABLE outbound_events (                          -- 모든 외부 호출/불일치 기록 → 재시도·대사
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL,                            -- toss_webhook_mismatch | erp_send | ...
  payload     JSONB NOT NULL,
  resolved    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── 9. 시드: 관리자 ───────────────────────────
INSERT INTO users (email, password_hash, name, role)
VALUES ('admin@richmarket.demo', 'CHANGE_ME_ARGON2ID', '리치관리자', 'admin')
ON CONFLICT DO NOTHING;
ALTER TABLE proto_reviews ADD COLUMN IF NOT EXISTS photo_url text;
ALTER TABLE proto_reviews ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE proto_reviews ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
UPDATE proto_reviews SET status='approved' WHERE status='pending';
ALTER TABLE proto_reviews ADD COLUMN IF NOT EXISTS report_reason text;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS code TEXT;
UPDATE affiliates SET code='AFF'||id WHERE code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_affiliates_code ON affiliates(code);
ALTER TABLE affiliate_payouts ADD COLUMN IF NOT EXISTS rate NUMERIC;
ALTER TABLE affiliate_payouts ADD COLUMN IF NOT EXISTS period TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_settlement_rows ON settlement_rows(seller_id, year, week);
CREATE TABLE IF NOT EXISTS search_keywords (
  kw      TEXT PRIMARY KEY,
  cnt     INT NOT NULL DEFAULT 0,
  last_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS price_history (
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  price      BIGINT NOT NULL,
  PRIMARY KEY (product_id, day)
);
CREATE TABLE IF NOT EXISTS product_qna (
  id         BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id    BIGINT REFERENCES users(id),
  question   TEXT NOT NULL,
  answer     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO search_keywords (kw, cnt) VALUES
 ('한우',412),('무선 이어폰',358),('로봇청소기',301),('다이어리',245),('프로틴',189),('매트리스',156)
ON CONFLICT (kw) DO NOTHING;
INSERT INTO price_history (product_id, day, price)
SELECT p.id, CURRENT_DATE - g.d,
       GREATEST(1000, ROUND(p.price * (0.86 + ((p.id*7 + g.d*13) % 23)::numeric / 100)))
  FROM products p CROSS JOIN generate_series(13, 0, -1) AS g(d)
ON CONFLICT (product_id, day) DO NOTHING;
INSERT INTO product_qna (product_id, user_id, question, answer) VALUES
 (1, (SELECT id FROM users WHERE email='user@demo'), '세탁기 돌려도 센서 고장 안 하나요?', '커버 분리 후 세탁 가능하며 센서는 방수 등급 IPX5입니다.')
ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS delivery_stores (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL, cat TEXT, phone TEXT,
  min_order BIGINT NOT NULL DEFAULT 10000,
  delivery_fee BIGINT NOT NULL DEFAULT 3000,
  eta_min INT NOT NULL DEFAULT 35,
  rating NUMERIC(2,1) NOT NULL DEFAULT 4.6,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paused','closed'))
);
CREATE TABLE IF NOT EXISTS delivery_menus (
  id BIGSERIAL PRIMARY KEY,
  store_id BIGINT NOT NULL REFERENCES delivery_stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL, price BIGINT NOT NULL, soldout BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS delivery_orders (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  store_id BIGINT NOT NULL REFERENCES delivery_stores(id),
  items_json JSONB NOT NULL,
  subtotal BIGINT NOT NULL, delivery_fee BIGINT NOT NULL, total BIGINT NOT NULL,
  addr TEXT NOT NULL, phone TEXT NOT NULL, request TEXT, door_free BOOLEAN NOT NULL DEFAULT false,
  rider TEXT, eta_min INT,
  status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted','cooking','rider_assigned','delivering','done')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO delivery_stores (name, cat, phone, min_order, delivery_fee, eta_min, rating) VALUES
 ('굽네치킨 부천원미점','치킨','032-663-9492',15000,2500,30,4.8),
 ('나연이네 즉석떡볶이','분식','032-667-0320',8000,2000,25,4.7),
 ('디저트39 부천중동위브점','카페·디저트','032-611-3933',10000,3000,35,5.0),
 ('한솥도시락 부천중동위브앞점','도시락','032-321-0770',10000,2500,35,4.0),
 ('싱싱한청과야채','과일·마켓','032-612-6608',13000,3500,45,4.4)
ON CONFLICT DO NOTHING;
INSERT INTO delivery_menus (store_id, name, price)
SELECT s.id, v.name, v.price FROM delivery_stores s
CROSS JOIN (VALUES
 ('제주 감귤 3kg',18000),
 ('사과 5입 선물세트',22000),
 ('계절과일 모둠 바구니',25000)) v(name,price)
WHERE s.name='싱싱한청과야채';
-- AI 아바타 / 가상 피팅 (2026-11-24)
CREATE TABLE IF NOT EXISTS avatars (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  name TEXT NOT NULL DEFAULT '내 아바타',
  gender TEXT NOT NULL DEFAULT 'female' CHECK (gender IN ('female','male')),
  skin TEXT, face TEXT, hair TEXT,
  height_cm INT, weight_kg INT,
  bust_cm INT, waist_cm INT, thigh_cm INT, shoe_mm INT,
  seed_url TEXT, prompt TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tryons (
  id BIGSERIAL PRIMARY KEY,
  avatar_id BIGINT NOT NULL REFERENCES avatars(id) ON DELETE CASCADE,
  product_id BIGINT REFERENCES products(id),
  product_name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'simulation',
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 창고대방출 / 소비기한 임박 / AI요리 / 중고거래 / 사이즈표 (2026-11-24)
ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE products ADD COLUMN IF NOT EXISTS cod_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS split_count INT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS expiry_date DATE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS size_chart JSONB;
INSERT INTO products (name, category, price, list_price, discount_rate, shipping_fee, stock, sale_type, cod_only, split_count)
SELECT * FROM (VALUES
 ('라면 40입 박스 (착불)','food',32000::bigint,42000::bigint,23,0,50,'warehouse',true,NULL::int),
 ('생수 2L 24입 박스 (4인 나누기·착불)','living',8900,11000,19,0,80,'warehouse',true,4),
 ('화장지 30롤 박스 (착불)','living',27900,35000,20,0,60,'warehouse',true,NULL::int),
 ('세탁세제 5L 대용량 (착불)','living',15900,19900,20,0,70,'warehouse',true,NULL::int)
) v WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.name=v.column1);
INSERT INTO products (name, category, price, list_price, discount_rate, shipping_fee, stock, expiry_date)
SELECT * FROM (VALUES
 ('우유 1L x 4팩 (소비기한 D-2)','food',7900::bigint,10800::bigint,26,0,30,(CURRENT_DATE+2)),
 ('두부 3모 (소비기한 D-1)','food',2900,3900,25,0,20,(CURRENT_DATE+1)),
 ('닭가슴살 냉장 5입 (소비기한 D-3)','food',11900,15900,25,0,25,(CURRENT_DATE+3)),
 ('계란 30구 (소비기한 D-4)','food',8900,11900,25,0,40,(CURRENT_DATE+4))
) v WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.name=v.column1);
INSERT INTO products (name, category, price, list_price, discount_rate, shipping_fee, stock)
SELECT * FROM (VALUES
 ('김치 1kg','food',6900::bigint,8900::bigint,22,0,100),
 ('두부 3모','food',3500,4200,16,0,100),
 ('돼지고기 앞다리 구이용 600g','food',9900,12900,23,0,60),
 ('대파 3본','food',3000,3900,23,0,80),
 ('양파 3개','food',4500,5500,18,0,80),
 ('우동면 4입','food',3600,4600,21,0,60),
 ('파스타면 500g','food',2900,3600,19,0,60),
 ('우유 1L','food',2980,3580,16,0,90),
 ('베이컨 100g','food',3800,4800,20,0,50),
 ('떡국떡 400g','food',3200,3900,17,0,50),
 ('어묵 3장','food',2800,3400,17,0,50),
 ('고추장 500g','food',4500,5500,18,0,60),
 ('된장 500g','food',4500,5500,18,0,60),
 ('콩나물 500g','food',1900,2400,20,0,80)
) v WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.name=v.column1);
UPDATE products SET size_chart='{"rows":[{"size":"FREE","note":"프리(사이즈 무관)"}]}'::jsonb WHERE name='겨울 극세사 파자마 3종';
CREATE TABLE IF NOT EXISTS recipes (
  id BIGSERIAL PRIMARY KEY, dish TEXT NOT NULL UNIQUE, emoji TEXT, video_query TEXT,
  ingredients JSONB NOT NULL, tip TEXT
);
INSERT INTO recipes (dish, emoji, video_query, ingredients, tip) VALUES
 ('김치찌개','🥘','김치찌개 끓이는 법','[{"name":"김치","grams":300,"buy":"김치 1kg","qty":1},{"name":"돼지고기(앞다리)","grams":200,"buy":"돼지고기 앞다리 구이용 600g","qty":1},{"name":"두부","grams":150,"buy":"두부 3모","qty":1},{"name":"대파","grams":30,"buy":"대파 3본","qty":1}]'::jsonb,'김치는 먼저 볶아야 감칠맛이 살아납니다'),
 ('부대찌개','🍲','부대찌개 끓이는 법','[{"name":"김치","grams":200,"buy":"김치 1kg","qty":1},{"name":"우동면","grams":100,"buy":"우동면 4입","qty":1},{"name":"돼지고기(앞다리)","grams":150,"buy":"돼지고기 앞다리 구이용 600g","qty":1},{"name":"두부","grams":100,"buy":"두부 3모","qty":1}]'::jsonb,'면은 마지막에 넣어야 불어나지 않습니다'),
 ('크림 파스타','🍝','크림 파스타 만드는 법','[{"name":"파스타면","grams":200,"buy":"파스타면 500g","qty":1},{"name":"베이컨","grams":100,"buy":"베이컨 100g","qty":1},{"name":"우유","grams":200,"buy":"우유 1L","qty":1},{"name":"양파","grams":50,"buy":"양파 3개","qty":1}]'::jsonb,'생크림 대신 우유+베이컨 기름으로 풍미를 냅니다'),
 ('제육볶음','🌶️','제육볶음 만드는 법','[{"name":"돼지고기(앞다리)","grams":500,"buy":"돼지고기 앞다리 구이용 600g","qty":1},{"name":"양파","grams":200,"buy":"양파 3개","qty":1},{"name":"고추장","grams":45,"buy":"고추장 500g","qty":1},{"name":"대파","grams":30,"buy":"대파 3본","qty":1}]'::jsonb,'고기는 양념에 30분 재워야 잡내가 없습니다'),
 ('분식집 떡볶이','🍢','떡볶이 만드는 법','[{"name":"떡국떡","grams":400,"buy":"떡국떡 400g","qty":1},{"name":"어묵","grams":150,"buy":"어묵 3장","qty":1},{"name":"고추장","grams":30,"buy":"고추장 500g","qty":1}]'::jsonb,'설탕을 조금 더하면 분식집 그 맛이 납니다'),
 ('된장찌개','🥣','된장찌개 끓이는 법','[{"name":"두부","grams":150,"buy":"두부 3모","qty":1},{"name":"된장","grams":30,"buy":"된장 500g","qty":1},{"name":"콩나물","grams":100,"buy":"콩나물 500g","qty":1},{"name":"대파","grams":30,"buy":"대파 3본","qty":1}]'::jsonb,'된장은 마지막 5분 전에 넣어야 향이 날아가지 않습니다')
ON CONFLICT (dish) DO NOTHING;
CREATE TABLE IF NOT EXISTS used_items (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  title TEXT NOT NULL, descr TEXT, price BIGINT NOT NULL DEFAULT 0,
  cond TEXT, phone TEXT, image_url TEXT,
  status TEXT NOT NULL DEFAULT 'selling',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 배달 조리정보 표기 의무화 (2026-11-24): 원산지·유기농·사입기간·조리과정 영상
ALTER TABLE delivery_stores ADD COLUMN IF NOT EXISTS origin_info TEXT;
ALTER TABLE delivery_stores ADD COLUMN IF NOT EXISTS organic BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE delivery_menus ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE delivery_menus ADD COLUMN IF NOT EXISTS organic BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE delivery_menus ADD COLUMN IF NOT EXISTS source_period TEXT;
ALTER TABLE delivery_menus ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE delivery_menus ADD COLUMN IF NOT EXISTS cook_info JSONB;
UPDATE delivery_stores SET origin_info='닭고기: 국내산(춘천) · 양념·튀김가루: 국내산', organic=false WHERE id=1;
UPDATE delivery_stores SET origin_info='쌀가루: 국내산 · 고추장·어묵: 국내산', organic=false WHERE id=2;
UPDATE delivery_stores SET origin_info='밀가루·버터: 수입(프랑스) · 우유·과일: 국내산', organic=true WHERE id=3;
UPDATE delivery_stores SET origin_info='쌀: 국내산(경기) · 채소: 국내산(부천농협) · 육류: 국내산', organic=true WHERE id=4;
UPDATE delivery_stores SET origin_info='과일: 국내산(제주·경북) · 채소: 국내산', organic=true WHERE id=5;
UPDATE delivery_menus SET origin='닭고기: 국내산(춘천)', organic=false, source_period='월·목 새벽 도매 입고 (주 2회)',
 cook_info='{"cook_time":"20분 (170도 튀김)","allergens":"닭고기, 계란, 밀","storage":"수령 후 냉장 3일 · 재가열 권장","video_query":"치킨 튀기는 법 조리과정"}'::jsonb
WHERE name IN ('굽네 오리지널 치킨','볼케이노 치킨 (반반)','고추마요 치킨');
UPDATE delivery_menus SET origin='쌀가루: 국내산', organic=false, source_period='화·금 오전 입고 (주 2회)',
 cook_info='{"cook_time":"주문 후 즉석 조리 12분","allergens":"밀, 새우(어묵)","storage":"당일 섭취 권장","video_query":"즉석 떡볶이 끓이는 법 조리과정"}'::jsonb
WHERE name IN ('즉석떡볶이 (2인)','치즈 추가','김말이 튀김 5입');
UPDATE delivery_menus SET origin='우유·과일: 국내산 · 밀가루: 수입(프랑스)', organic=true, source_period='월·수·금 오전 베이크 (당일 제조)',
 cook_info='{"cook_time":"당일 베이크 (보관 무조리)","allergens":"밀, 우유, 계란, 견과","storage":"냉장 3일","video_query":"케이크 베이킹 과정"}'::jsonb
WHERE name IN ('고르곤졸라 케이크','애플망고 케이크','아이스 아메리카노');
UPDATE delivery_menus SET origin='쌀: 국내산(경기) · 채소·육류: 국내산', organic=true, source_period='매일 새벽 조리 · 당일 배달',
 cook_info='{"cook_time":"당일 조리 (조리 후 4시간 내 배달)","allergens":"대두, 밀(일부)","storage":"수령 후 냉장 2일","video_query":"도시락 만드는 법 조리과정"}'::jsonb
WHERE name IN ('슈프림 소고기 덮밥','제주흑돼지 김치제육 도시락','참치마요 삼각김밥');
UPDATE delivery_menus SET origin='과일: 국내산(제주·경북)', organic=true, source_period='일·수 새벽 청과물 입고 (주 2회)',
 cook_info='{"cook_time":"조리 없음 (무가당 생과일)","allergens":"해당 없음","storage":"냉장 5일 · 실온 보관 금지","video_query":"과일 손질 보관 방법"}'::jsonb
WHERE name IN ('제주 감귤 3kg','사과 5입 선물세트','계절과일 모둠 바구니');
-- 쿠폰 대장간 (2026-11-24): 판매자 쿠폰 제작 · 최대 5개 · 등록순 슬라이드 노출
CREATE TABLE IF NOT EXISTS coupons (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'amount' CHECK (discount_type IN ('amount','percent')),
  discount_value BIGINT NOT NULL,
  min_order BIGINT NOT NULL DEFAULT 0,
  max_uses INT NOT NULL DEFAULT 100,
  used_count INT NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#E4232D',
  bg_color TEXT NOT NULL DEFAULT '#FFF3D6',
  message TEXT,
  valid_until DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_coupons (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  coupon_id BIGINT NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  used BOOLEAN NOT NULL DEFAULT false,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO coupons (user_id, title, discount_type, discount_value, min_order, max_uses, color, bg_color, message, valid_until, created_at)
SELECT u.id, v.title, v.dtype, v.dv, v.mino, 100, v.color, v.bg, v.msg, CURRENT_DATE + 14, now() - (v.hrs || ' hours')::interval
FROM (VALUES
 ('첫 구매 감사 2,000원 할인','amount',2000::bigint,15000::bigint,'#E4232D','#FFF3D6','리치마켓 신규 고객 감사 쿠폰',3),
 ('울 코트 구매 시 10% 할인','percent',10,50000,'#131A2E','#FFE9C7','겨울 시즌 한정 · 유효기간 14일',2),
 ('장바구니 5,000원 할인','amount',5000,40000,'#0E8A3E','#EAF7EE','4만원 이상 주문 시 적용',1)
) v(title,dtype,dv,mino,color,bg,msg,hrs)
JOIN users u ON u.email='seller@demo'
WHERE NOT EXISTS (SELECT 1 FROM coupons c WHERE c.title=v.title);
-- AI 고객센터 (2026-11-24): AI 상담원 + 관리자 실시간 보고
CREATE TABLE IF NOT EXISTS support_chats (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  intent TEXT,
  confidence NUMERIC(3,2) DEFAULT 1.0,
  escalated BOOLEAN NOT NULL DEFAULT false,
  resolved BOOLEAN NOT NULL DEFAULT false,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_created ON support_chats (created_at DESC);
-- v7.9: 알림 설정 · GPS 배송현황 (2026-11-24)
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
