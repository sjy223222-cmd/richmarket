import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

/** 네이버쇼핑 벤치마크 — 급상승 검색어 · 가격이력 · 상품 문의 */
@Injectable()
export class DiscoveryService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async trending() {
    return (await this.pool.query('SELECT kw, cnt, last_at FROM search_keywords ORDER BY cnt DESC, last_at DESC LIMIT 10')).rows;
  }

  async recordSearch(kw: string) {
    const k = kw.trim();
    if (!k || k.length > 40) return { recorded: false };
    await this.pool.query(
      'INSERT INTO search_keywords (kw, cnt, last_at) VALUES ($1,1,now()) ON CONFLICT (kw) DO UPDATE SET cnt=search_keywords.cnt+1, last_at=now()', [k]);
    return { recorded: true };
  }

  async priceHistory(productId: number) {
    return (await this.pool.query(
      'SELECT day, price FROM price_history WHERE product_id=$1 ORDER BY day', [productId])).rows;
  }

  /** 리뷰 키워드 요약 — 실제 승인 후기 텍스트 집계(시제품), 상품은 결정론 시드 */
  async reviewKeywords(productId: number) {
    const real = (await this.pool.query(
      "SELECT content, rating FROM proto_reviews WHERE campaign_id=$1 AND status='approved'", [productId])).rows;
    const KW: [string, RegExp][] = [
      ['가성비', /가성비|저렴|가격 대비|비용/g], ['빠른배송', /배송|빠르|도착/g],
      ['품질', /품질|좋|만족|훌륭/g], ['재구매', /재구매|다시 구|또 구/g],
      ['포장', /포장|깔끔/g], ['사이즈', /사이즈|크기|작/g], ['소음', /소음|소리|조용/g]];
    if (real.length) {
      const counts: Record<string, number> = {};
      let pos = 0, neg = 0;
      for (const r of real) {
        if (r.rating >= 4) pos++; else neg++;
        for (const [k, re] of KW) { const n = (String(r.content).match(re) || []).length; if (n) counts[k] = (counts[k] || 0) + n; }
      }
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([kw, n]) => ({ kw, n }));
      return { source: 'real', reviews: real.length, top, pos, neg };
    }
    const seed = [...String(productId)].reduce((a, c) => a + c.charCodeAt(0), 0);
    const base = [['가성비', 18 + seed % 22], ['빠른배송', 14 + seed % 18], ['품질좋음', 12 + seed % 15], ['재구매의사', 7 + seed % 9], ['포장꼼꼼', 5 + seed % 7], ['설명과동일', 4 + seed % 6]];
    const top = base.sort((a, b) => (b[1] as number) - (a[1] as number)).slice(0, 5).map(([kw, n]) => ({ kw, n }));
    return { source: 'demo', reviews: 0, top, pos: 0, neg: 0 };
  }

  async qnaList(productId: number) {
    return (await this.pool.query(
      'SELECT q.id, q.question, q.answer, q.created_at, COALESCE(u.name,\'익명\') AS asker FROM product_qna q LEFT JOIN users u ON u.id=q.user_id WHERE q.product_id=$1 ORDER BY q.created_at DESC LIMIT 50', [productId])).rows;
  }

  async askQna(productId: number, userId: number | null, question: string) {
    const { rows } = await this.pool.query(
      'INSERT INTO product_qna (product_id, user_id, question) VALUES ($1,$2,$3) RETURNING id', [productId, userId, question]);
    return { asked: true, id: rows[0].id, note: '판매자 답변 대기' };
  }

  /** 오늘의 제품 — 금일 전시 상품 + 신규판매자(24시간 내 입점) 무상 상단노출, 신규판매자순→전시순 */
  async todayProducts() {
    return (await this.pool.query(
      `SELECT p.id, p.name, p.category, p.price, p.list_price, p.discount_rate,
              s.store_name, p.listed_at, s.registered_at AS seller_registered_at,
              (s.registered_at IS NOT NULL AND s.registered_at > now() - interval '24 hours') AS free_exposure
       FROM products p LEFT JOIN sellers s ON s.id = p.seller_id
       WHERE p.status='on_sale'
         AND (p.listed_at >= date_trunc('day', now())
              OR (s.registered_at IS NOT NULL AND s.registered_at > now() - interval '24 hours'))
       ORDER BY s.registered_at ASC NULLS LAST, p.listed_at ASC
       LIMIT 30`)).rows;
  }
}
