import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

/** 유료 상단노출 — 선충전 잔액제(최소 5만원 충전, 이용 시 잔액 차감) */
const SECTIONS = ['rank', 'direct', 'proto', 'goldbox'] as const;
const SECTION_NAMES: Record<string, string> = {
  rank: '실시간 랭킹', direct: '제조사 직거래', proto: '시제품 랩', goldbox: '골드박스 특가',
};

@Injectable()
export class AdsService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: this.config.get<string>('db.url') }); }

  private async sellerIdOf(userId: number): Promise<number> {
    const { rows } = await this.pool.query('SELECT id FROM sellers WHERE user_id=$1 LIMIT 1', [userId]);
    if (!rows.length) throw new ForbiddenException('판매자만 이용할 수 있습니다');
    return rows[0].id;
  }

  async me(userId: number) {
    const sid = await this.sellerIdOf(userId);
    const cr = await this.pool.query('SELECT COALESCE(SUM(amount),0)::bigint AS charged FROM ad_credits WHERE seller_id=$1', [sid]);
    const sp = await this.pool.query('SELECT COALESCE(SUM(amount),0)::bigint AS spent FROM ad_bids WHERE seller_id=$1 AND paid', [sid]);
    const bids = await this.pool.query(
      'SELECT id, section, product_name, amount, day, created_at FROM ad_bids WHERE seller_id=$1 ORDER BY created_at DESC LIMIT 20', [sid]);
    return {
      charged: Number(cr.rows[0].charged), spent: Number(sp.rows[0].spent),
      balance: Number(cr.rows[0].charged) - Number(sp.rows[0].spent),
      min_charge: 50000, sections: SECTIONS.map(s => ({ id: s, name: SECTION_NAMES[s] })),
      bids: bids.rows,
    };
  }

  /** 충전 — 최소 5만원 (골드박스 첫 이용 선충전 포함). 실결제는 토스 테스트키 연동 전까지 시뮬레이션 */
  async charge(userId: number, amount: number) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 50000) throw new BadRequestException('최소 충전 금액은 50,000원입니다');
    const sid = await this.sellerIdOf(userId);
    const { rows } = await this.pool.query(
      'INSERT INTO ad_credits (seller_id, amount, method) VALUES ($1,$2,$3) RETURNING id, amount, created_at',
      [sid, amt, 'toss_simulated']);
    return { charged: Number(rows[0].amount), balance_after: (await this.me(userId)).balance };
  }

  /** 상단노출 입찰 — 잔액에서 즉시 차감 */
  async bid(userId: number, section: string, productName: string, amount: number) {
    if (!SECTIONS.includes(section as any)) throw new BadRequestException('알 수 없는 노출 섹션입니다');
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 1000) throw new BadRequestException('최소 노출 금액은 1,000원입니다');
    if (!productName || productName.length > 120) throw new BadRequestException('상품명이 필요합니다');
    const sid = await this.sellerIdOf(userId);
    const bal = await this.me(userId);
    if (bal.balance < amt) throw new BadRequestException(`잔액 부족 — 현재 잔액 ${bal.balance.toLocaleString()}원, 충전 후 이용하세요`);
    const { rows } = await this.pool.query(
      `INSERT INTO ad_bids (seller_id, section, product_name, amount, day, paid)
       VALUES ($1,$2,$3,$4,current_date,true) RETURNING id, section, product_name, amount, day`,
      [sid, section, productName, amt]);
    const top = await this.top(section);
    return { ok: true, bid: rows[0], balance_after: bal.balance - amt, section_top: top };
  }

  /** 오늘 해당 섹션의 광고 1위 (금액 내림차순, 동률 시 최신) */
  async top(section: string) {
    const { rows } = await this.pool.query(
      `SELECT b.product_name, b.amount, s.store_name
       FROM ad_bids b JOIN sellers s ON s.id=b.seller_id
       WHERE b.section=$1 AND b.day=current_date AND b.paid
       ORDER BY b.amount DESC, b.created_at DESC LIMIT 1`, [section]);
    return rows[0] || null;
  }

  async live(section: string) {
    if (!SECTIONS.includes(section as any)) throw new BadRequestException('알 수 없는 노출 섹션입니다');
    return { section, name: SECTION_NAMES[section], ad: await this.top(section) };
  }
}
