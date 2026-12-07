import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

const CAT_MAP: [RegExp, string][] = [
  [/스마트폰|휴대폰|갤럭시|아이폰/, 'digital'],
  [/노트북|컴퓨터|oled/, 'digital'],
  [/이어폰|블루투스|스피커/, 'digital'],
  [/청소기|로봇/, 'living'],
  [/매트리스|침대|협탁|테이블|수납/, 'living'],
  [/티셔츠|후드|코트|데님|청바지|파자마|옷|팬츠/, 'fashion'],
  [/앰플|세럼|화장품|스킨케어|컬러링/, 'beauty'],
  [/한우|귤|간식|라면|우유|먹을|요리|재료/, 'food'],
  [/사료|강아지|고양이/, 'pet'],
  [/책|다이어리|자기계발|플래너/, 'book'],
  [/아령|러닝머신|운동|홈트|프로틴/, 'sports'],
  [/아기|유아|물티슈|백팩/, 'kids'],
];
const STOP = /(\d+)\s*만원|이하|아래|이상|부터|까지|추천|찾아|알려줘|보여줘|주세요|싶어|해줘|최저가|저렴한|인기|베스트|괜찮은|좋은/g;
const DELIVERY_RE = /배달|치킨|떡볶이|분식|카페|디저트|도시락|과일|마켓/;

@Injectable()
export class SpecialService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async warehouse() {
    return (await this.pool.query(
      "SELECT * FROM products WHERE sale_type='warehouse' AND status='on_sale' ORDER BY id")).rows;
  }

  async expiring(days: number) {
    const d = Math.min(30, Math.max(1, Number(days) || 7));
    return (await this.pool.query(
      `SELECT *, (expiry_date - CURRENT_DATE)::int AS days_left FROM products
        WHERE expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + ($1)::int AND status='on_sale'
        ORDER BY expiry_date, id`, [d])).rows;
  }

  async usedList() {
    return (await this.pool.query(
      "SELECT u.*, u2.name AS owner FROM used_items u LEFT JOIN users u2 ON u2.id=u.user_id WHERE u.status='selling' ORDER BY u.created_at DESC LIMIT 60")).rows;
  }

  async usedCreate(userId: number, dto: any) {
    if (!dto.title || String(dto.title).trim().length < 2) throw new BadRequestException('상품명을 확인해 주세요');
    const price = Number(dto.price);
    if (isNaN(price) || price < 0) throw new BadRequestException('가격을 확인해 주세요');
    const { rows } = await this.pool.query(
      `INSERT INTO used_items (user_id, title, descr, price, cond, phone) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [userId, String(dto.title).slice(0, 100), String(dto.descr || '').slice(0, 500), price,
       dto.cond || '중고', String(dto.phone || '').slice(0, 20)]);
    return { item: rows[0] };
  }

  async recipe(dish: string) {
    const { rows } = await this.pool.query('SELECT * FROM recipes WHERE dish ILIKE $1 LIMIT 1', ['%' + (dish || '') + '%']);
    const r = rows[0];
    if (!r) throw new NotFoundException('레시피를 찾지 못했습니다 — 김치찌개, 부대찌개, 떡볶이, 파스타, 제육볶음, 된장찌개를 요청해 보세요');
    const ings = r.ingredients as any[];
    const recs: any[] = [];
    for (const ing of ings) {
      const p = (await this.pool.query(
        "SELECT id, name, price FROM products WHERE name=$1 AND status='on_sale' LIMIT 1", [ing.buy])).rows[0];
      if (p) recs.push({ product_id: Number(p.id), name: p.name, price: Number(p.price), qty: ing.qty || 1, for_ing: ing.name, grams: ing.grams });
    }
    return { recipe: { dish: r.dish, emoji: r.emoji, video_query: r.video_query, tip: r.tip, ingredients: ings }, recommendations: recs, mode: 'simulation' };
  }

  async searchAi(q: string) {
    const s = String(q || '').trim();
    if (s.length < 2) throw new BadRequestException('검색어를 2자 이상 입력해 주세요');
    let maxPrice: number | null = null;
    const mp = s.match(/(\d+)\s*만원/);
    if (mp) maxPrice = Number(mp[1]) * 10000;
    let cat: string | null = null;
    for (const [re, c] of CAT_MAP) if (re.test(s)) { cat = c; break; }
    const tokens = s.replace(STOP, ' ').split(/\s+/).map(t => t.replace(/[^\w가-힣]/g, '')).filter(t => t.length > 1);
    const vals: any[] = []; const wh: string[] = [];
    if (cat) { vals.push(cat); wh.push('category=$' + vals.length); }
    if (tokens.length) { vals.push(tokens.map(t => '%' + t + '%')); wh.push('name ILIKE ANY($' + vals.length + ')'); }
    if (maxPrice) { vals.push(maxPrice); wh.push('price <= $' + vals.length); }
    let sql = 'SELECT id, name, category, price, list_price, discount_rate, shipping_fee, stock FROM products WHERE status=\'on_sale\'';
    if (wh.length) sql += ' AND ' + wh.join(' AND ');
    sql += ' ORDER BY discount_rate DESC, id LIMIT 8';
    const results = (await this.pool.query(sql, vals)).rows;
    let delivery = null;
    if (DELIVERY_RE.test(s)) {
      delivery = (await this.pool.query(
        'SELECT id, name, cat, eta_min, min_order, delivery_fee, rating FROM delivery_stores WHERE status=\'open\' ORDER BY rating DESC LIMIT 5')).rows;
    }
    return { intent: { q: s, category: cat, maxPrice, keywords: tokens }, results, delivery_stores: delivery, mode: 'simulation' };
  }

  async sizeRec(id: number, bust?: number, waist?: number) {
    const p = (await this.pool.query('SELECT * FROM products WHERE id=$1', [id])).rows[0];
    if (!p) throw new NotFoundException('상품을 찾을 수 없습니다');
    const chart = p.size_chart;
    if (!chart) throw new NotFoundException('사이즈표가 등록된 상품이 아닙니다');
    const rows = (chart as any).rows || [];
    let recommended = null;
    if (rows.length && (bust || waist)) {
      const fit = rows.filter((r: any) => (r.bust && bust ? bust >= r.bust[0] && bust <= r.bust[1] : false)
        || (r.waist && waist ? waist >= r.waist[0] && waist <= r.waist[1] : false));
      recommended = fit.length ? fit[fit.length - 1].size : rows[0].size;
    } else if (rows.length) recommended = rows[0].size;
    return { product: p.name, recommended, chart: rows, given: { bust: bust || null, waist: waist || null } };
  }

  async prefsGet(userId: number) {
    const { rows } = await this.pool.query('SELECT prefs FROM user_prefs WHERE user_id=$1', [userId]);
    return rows[0] ? rows[0].prefs : { order: true, promo: false, review: true, restock: true, night: false };
  }

  async prefsPut(userId: number, dto: any) {
    await this.pool.query(
      `INSERT INTO user_prefs (user_id, prefs) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET prefs=$2, updated_at=now()`, [userId, JSON.stringify(dto || {})]);
    return this.prefsGet(userId);
  }

  async track(orderId: number, userId: number) {
    const { rows } = await this.pool.query(
      `SELECT o.*, s.name AS store_name FROM delivery_orders o JOIN delivery_stores s ON s.id=o.store_id WHERE o.id=$1`, [orderId]);
    const o = rows[0];
    if (!o) throw new NotFoundException('주문을 찾을 수 없습니다');
    if (Number(o.user_id) !== Number(userId)) throw new ForbiddenException('내 주문이 아닙니다');
    const WAY = [[126.783, 37.484], [126.793, 37.492], [126.803, 37.498], [126.813, 37.503], [126.823, 37.506]];
    const LABEL = ['가게 출발', '부천시청 인근', '중동 상권', '원미로 진입', '목적지 도착권'];
    if (o.status === 'done') {
      return { order: { id: Number(o.id), store: o.store_name, status: o.status }, percent: 100, stage: 4, stage_label: LABEL[4], rider: { lat: WAY[4][1], lng: WAY[4][0] }, eta_left_min: 0, waypoints: WAY, mode: 'simulation' };
    }
    const started = new Date(o.created_at).getTime();
    const elapsedMin = Math.max(0, (Date.now() - started) / 60000);
    const eta = o.eta_min || 35;
    const pct = Math.min(99, Math.round(elapsedMin / eta * 100));
    const wi = Math.min(3, Math.floor(pct / 25));
    return { order: { id: Number(o.id), store: o.store_name, status: o.status }, percent: pct, stage: wi, stage_label: LABEL[wi], rider: { lat: WAY[wi][1], lng: WAY[wi][0] }, eta_left_min: Math.max(0, eta - Math.round(elapsedMin)), waypoints: WAY, mode: 'simulation' };
  }
}
