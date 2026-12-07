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
