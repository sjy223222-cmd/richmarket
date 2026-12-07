import { Controller, Get, Param, Patch, Post, SetMetadata, UseGuards } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ROLES_KEY, RolesGuard } from '../../common/guards/roles.guard';
import { SettlementService } from '../settlement/settlement.service';
import { NotificationsService } from '../notifications/notifications.service';

@Controller('api/v1/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@SetMetadata(ROLES_KEY, ['admin'])
export class AdminController {
  private pool: Pool;
  constructor(private config: ConfigService, private settlement: SettlementService, private notify: NotificationsService) {
    this.pool = new Pool({ connectionString: config.get<string>('db.url') });
  }

  /** 관리자 백오피스 단일 집합 — 프론트가 화면을 그대로 그리는 형태로 반환 */
  @Get('overview')
  async overview() {
    const users = (await this.pool.query(
      `SELECT u.id, u.email, u.name, u.role, u.marketing_agree, u.status, u.created_at,
              COALESCE(pl.points,0) AS points,
              (SELECT count(*) FROM orders o WHERE o.buyer_id=u.id)::int AS orders,
              s.store_name AS store, s.id AS seller_id, s.status AS seller_status, s.erp_linked,
              s.biz_no, s.cats, s.cycle
         FROM users u
         LEFT JOIN (SELECT user_id, SUM(CASE WHEN type='earn' THEN amount ELSE -amount END) points FROM points_ledger GROUP BY user_id) pl ON pl.user_id=u.id
         LEFT JOIN sellers s ON s.user_id=u.id
        ORDER BY u.id`)).rows;
    const orders = (await this.pool.query(
      `SELECT o.id, o.order_no, o.status, o.total, o.shipping_fee, o.created_at, o.paid_at,
              b.name AS buyer_name, b.email AS buyer_email, o.affiliate_id AS aff,
              (SELECT json_agg(json_build_object('name', i.name_snapshot, 'qty', i.qty, 'price', i.price_snapshot, 'sellerId', i.seller_id))
                 FROM order_items i WHERE i.order_id=o.id) AS items
         FROM orders o JOIN users b ON b.id=o.buyer_id
        ORDER BY o.created_at DESC LIMIT 200`)).rows;
    const settlementRows = (await this.pool.query(
      `SELECT r.*, s.store_name, s.user_id AS seller_user_id FROM settlement_rows r JOIN sellers s ON s.id=r.seller_id ORDER BY r.year DESC, r.week DESC`)).rows;
    const affiliates = (await this.pool.query(`SELECT * FROM affiliates ORDER BY id`)).rows;
    const affiliatePayouts = (await this.pool.query(
      `SELECT p.*, a.name FROM affiliate_payouts p JOIN affiliates a ON a.id=p.affiliate_id ORDER BY p.paid_at DESC`)).rows;
    const stats = (await this.pool.query(
      `SELECT (SELECT count(*) FROM users)::int users,
              (SELECT count(*) FROM users WHERE role='seller')::int sellers,
              (SELECT count(*) FROM sellers WHERE status='pending')::int pending_sellers,
              (SELECT count(*) FROM orders)::int orders,
              (SELECT COALESCE(sum(total),0) FROM orders)::bigint revenue`)).rows[0];
    return { stats, users, orders, settlementRows, affiliates, affiliatePayouts };
  }

  @Patch('sellers/:id/approve')
  async approve(@Param('id') id: string) {
    const { rows } = await this.pool.query(
      `UPDATE sellers SET status='approved', approved_at=now() WHERE id=$1 AND status='pending' RETURNING user_id, store_name`, [id]);
    if (rows[0]) await this.notify.transactional('RM_SELLER_APPROVED', rows[0].user_id, { store: rows[0].store_name });
    return { approved: rows.length };
  }

  @Patch('sellers/:id/reject')
  async reject(@Param('id') id: string) {
    const { rows } = await this.pool.query(`UPDATE sellers SET status='rejected' WHERE id=$1 AND status='pending' RETURNING id`, [id]);
    return { rejected: rows.length };
  }

  /** 정산 지급 실행(판매자 단위, scheduled → paid, 멱등) */
  @Post('sellers/:sellerId/settlements/pay')
  async paySettlement(@Param('sellerId') sellerId: string) {
    return this.settlement.payForSeller(Number(sellerId));
  }

  /** 정산 집계 + 취소 차감 수동 트리거(배치 대용) */
  @Post('settlements/aggregate')
  async aggregate() {
    await this.settlement.aggregateDaily();
    const net = await (this.settlement as any).netCancellations?.() ?? { netted: 0 };
    const total = (await this.pool.query(`SELECT count(*)::int AS n, COALESCE(sum(refund_deduction),0) AS refund FROM settlement_rows`)).rows[0];
    return { ...net, rows: total.n, totalRefund: Number(total.refund) };
  }

  /** 주문별 정산 명세 */
  @Get('settlements/:sellerId/statement')
  async statement(@Param('sellerId') sellerId: string) {
    return (this.settlement as any).statement(Number(sellerId));
  }

  /** 제휴사 정산 지급 v2 — 등급 리베이트(월 귀속매출 100만↑ +1%p, 300만↑ +2%p, 상한 15%) + 월 1회 멱등 */
  @Post('affiliates/:id/pay')
  async payAffiliate(@Param('id') id: string) {
    const a = (await this.pool.query(`SELECT * FROM affiliates WHERE id=$1`, [id])).rows[0];
    if (!a) return { error: 'not_found' };
    const period = new Date().toISOString().slice(0, 7);
    const dup = (await this.pool.query(`SELECT id FROM affiliate_payouts WHERE affiliate_id=$1 AND period=$2`, [id, period])).rows[0];
    if (dup) return { skipped: true, note: `이미 ${period} 지급 처리됨`, payoutId: dup.id };
    const live = (await this.pool.query(
      `SELECT COALESCE(sum(total),0) AS amt, count(*)::int AS n FROM orders WHERE affiliate_id=$1`, [id])).rows[0];
    const attributed = Number(a.base_amount) + Number(live.amt);
    const eff = Math.min(15, Number(a.rate) + (attributed >= 3000000 ? 2 : attributed >= 1000000 ? 1 : 0));
    const amount = Math.round(attributed * eff / 100);
    const { rows } = await this.pool.query(
      `INSERT INTO affiliate_payouts (affiliate_id, amount, paid_at, rate, period) VALUES ($1,$2,now(),$3,$4)
       RETURNING id, amount, paid_at`, [id, amount, eff, period]);
    return { paid: amount, effectiveRate: eff, attributed, attributedOrders: live.n, period, payout: rows[0] };
  }

  /** 제휴사 정산서 — 귀속 주문 라인업 */
  @Get('affiliates/:id/statement')
  async affStatement(@Param('id') id: string) {
    return (await this.pool.query(
      `SELECT o.order_no, o.total, o.status, o.created_at, u.name AS buyer
         FROM orders o JOIN users u ON u.id=o.buyer_id
        WHERE o.affiliate_id=$1 ORDER BY o.created_at DESC LIMIT 200`, [id])).rows;
  }
}
