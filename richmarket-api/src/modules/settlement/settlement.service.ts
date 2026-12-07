import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../notifications/notifications.service';

/** 설계서 7장 — 정산 원장: 실 지급예정금 = 판매금액 − 수수료10% − 차감(반품/취소). 지급은 멱등키 보호 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);
  private pool!: Pool;
  constructor(private config: ConfigService, private notify: NotificationsService) {
    this.pool = new Pool({ connectionString: config.get<string>('db.url') });
  }

  /** 매일 새벽 배치(@nestjs/schedule) — 구매확정/배송완료+7일 주문을 주차별 settlement_rows에 합산 */
  async aggregateDaily() {
    const { rows } = await this.pool.query(
      `SELECT i.seller_id,
              date_trunc('week', o.confirmed_at + interval '32400 seconds') AS wk,
              count(*)::int AS cnt, sum(i.price_snapshot*i.qty) AS gross
         FROM order_items i
         JOIN orders o ON o.id=i.order_id
        WHERE o.status='confirmed' AND o.confirmed_at >= now() - interval '30 days'
        GROUP BY 1,2`);
    for (const r of rows) {
      const fee = Math.round(Number(r.gross) * 0.10);
      await this.pool.query(
        `INSERT INTO settlement_rows (seller_id, year, week, gross, fee, refund_deduction, net_payable, status)
         VALUES ($1, EXTRACT(YEAR FROM $2::timestamptz)::int, EXTRACT(WEEK FROM $2::timestamptz)::int, $3, $4, 0, $5, 'aggregating')
         ON CONFLICT (seller_id, year, week) DO UPDATE
           SET gross = settlement_rows.gross + EXCLUDED.gross,
               fee   = settlement_rows.fee + EXCLUDED.fee,
               net_payable = settlement_rows.net_payable + EXCLUDED.net_payable`,
        [r.seller_id, r.wk, r.gross, fee, Number(r.gross) - fee]);
    }
    await this.netCancellations();
    this.logger.log(`정산 집계 배치 완료: ${rows.length} rows`);
  }

  async rowsBySeller(sellerId: number) {
    const { rows } = await this.pool.query(
      `SELECT * FROM settlement_rows WHERE seller_id=$1 ORDER BY year DESC, week DESC`, [sellerId]);
    return rows;
  }

  /** D+7 지급 실행 — 상태 검사 + 멱등키로 이중지급 방지 */
  async payoutDueSettlements() {
    const { rows } = await this.pool.query(
      `SELECT s.*, b.bank, b.bank_no, b.holder, s.id AS sid
         FROM settlement_rows s JOIN sellers sl ON sl.id=s.seller_id
         JOIN seller_bank_accounts b ON b.seller_id=sl.id AND b.verified
        WHERE s.status='scheduled' AND s.payout_date <= now()`);
    let paid = 0;
    for (const r of rows) {
      const idemKey = `payout:${r.sid}`;
      // TODO: 실제 이체 실행(은행 API or 수동 이체 후 기록). 이중 승인(대표+관리자) 정책 적용(§10)
      await this.pool.query(`UPDATE settlement_rows SET status='paid', paid_at=now(), payout_ref=$2 WHERE id=$1 AND status='scheduled'`, [r.sid, idemKey]);
      await this.notify.transactional('RM_SETTLEMENT_PAID', (await this.sellerUserId(r.seller_id)), {
        amount: Number(r.net_payable).toLocaleString('ko-KR') + '원', week: `${r.year}년 ${r.week}주차`,
      });
      paid++;
    }
    return { paid };
  }

  /** 관리자: 특정 판매자 scheduled 행 전체 지급 실행(멱등: 상태 검사) */
  async payForSeller(sellerId: number) {
    const { rows } = await this.pool.query(
      "UPDATE settlement_rows SET status='paid', paid_at=now(), payout_ref='admin_'||now() WHERE seller_id=$1 AND status='scheduled' RETURNING id, net_payable", [sellerId]);
    if (rows.length) {
      await this.notify.transactional('RM_SETTLEMENT_PAID', await this.sellerUserId(sellerId), {
        amount: rows.reduce((s, r) => s + Number(r.net_payable), 0).toLocaleString('ko-KR') + '원',
        week: rows.length + '주차',
      });
    }
    return { paidRows: rows.length, total: rows.reduce((s, r) => s + Number(r.net_payable), 0) };
  }

  /** 반품/취소 차감 — 미지급(aggregating/scheduled) 행에 취소 금액 반영. 최근 미지급 행 1개에 차감(운영 단순화) */
  async netCancellations() {
    const { rows } = await this.pool.query(
      `SELECT i.seller_id, COALESCE(sum(i.price_snapshot*i.qty),0) AS amt
         FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE o.status='canceled' GROUP BY 1`);
    let netted = 0;
    for (const r of rows) {
      const upd = await this.pool.query(
        `UPDATE settlement_rows SET refund_deduction=$2, net_payable=GREATEST(0, gross-fee-$2), status='scheduled', payout_date=COALESCE(payout_date, now()+interval '7 days')
          WHERE id=(SELECT id FROM settlement_rows WHERE seller_id=$1 AND status IN ('aggregating','scheduled') ORDER BY year DESC, week DESC LIMIT 1)
         RETURNING id`, [r.seller_id, Number(r.amt)]);
      netted += upd.rowCount ?? 0;
    }
    return { netted };
  }

  /** 주문별 정산 명세(라인업) — 관리자/판매자 확인용 */
  async statement(sellerId: number) {
    return (await this.pool.query(
      `SELECT o.order_no, o.status, o.paid_at, o.confirmed_at, i.name_snapshot AS name, i.qty, i.price_snapshot AS price,
              ROUND(i.price_snapshot*i.qty*0.10) AS fee, (i.price_snapshot*i.qty) - ROUND(i.price_snapshot*i.qty*0.10) AS net
         FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE i.seller_id=$1 ORDER BY o.created_at DESC LIMIT 200`, [sellerId])).rows;
  }

  private async sellerUserId(sellerId: number): Promise<number> {
    const { rows } = await this.pool.query('SELECT user_id FROM sellers WHERE id=$1', [sellerId]);
    return rows[0].user_id;
  }
}
