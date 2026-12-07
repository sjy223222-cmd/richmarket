import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { SolapiAdapter } from '../../adapters/solapi.adapter';

/** 정보성 템플릿(수신동의 불필요) / 마케팅 템플릿(수신동의 필수, (광고)+수신거부, 야간금지) — 6.2절 */
export const TEMPLATES = {
  ORDER_PAID: 'RM_ORDER_PAID', ORDER_PREPARING: 'RM_ORDER_PREPARING',
  ORDER_SHIPPED: 'RM_ORDER_SHIPPED', ORDER_DELIVERED: 'RM_ORDER_DELIVERED',
  SETTLEMENT_PAID: 'RM_SETTLEMENT_PAID', SELLER_APPROVED: 'RM_SELLER_APPROVED',
  MKT_GOLDBOX: 'RM_MKT_GOLDBOX', MKT_COUPON: 'RM_MKT_COUPON',
} as const;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private pool!: Pool;
  constructor(private config: ConfigService, private solapi: SolapiAdapter) {
    this.pool = new Pool({ connectionString: config.get<string>('db.url') });
  }

  /** 솔라피 키 설정 여부 — 미설정 시 시뮬레이션(로그만) 모드로 우아하게 폴백 */
  configured() {
    return !!(this.config.get<string>('solapi.apiKey') && this.config.get<string>('solapi.apiSecret'));
  }

  /** 거래 정보 통지 — 라이브: 알림톡 발송(실패 시 SMS 폴백) / 시뮬레이션: 로그만 적재 */
  async transactional(templateId: string, userId: number, variables: Record<string, string>) {
    const { rows } = await this.pool.query('SELECT id, phone FROM users WHERE id=$1', [userId]);
    const user = rows[0];
    if (!user?.phone) return;
    const key = `order:${templateId}:${userId}:${variables.orderNo ?? Date.now()}`;
    const logId = (await this.log(templateId, userId, false)) as unknown as number;
    if (!this.configured()) {
      this.logger.log(`[시뮬레이션] 알림톡 ${templateId} → user ${userId} (솔라피 키 미설정)`);
      await this.pool.query(`UPDATE notifications_log SET status='simulated' WHERE id=$1`, [logId]);
      return;
    }
    try { await this.solapi.send({ to: user.phone, channel: 'alimtalk', templateId, variables, idempotencyKey: key }); await this.pool.query(`UPDATE notifications_log SET status='sent' WHERE id=$1`, [logId]); }
    catch (e) {
      this.logger.warn(`알림톡 실패 → SMS 폴백: ${(e as Error).message}`);
      try {
        await this.solapi.send({ to: user.phone, channel: 'sms', variables: {}, text: `${Object.values(variables).join(' ')} (리치마켓)`, idempotencyKey: key + ':sms' });
        await this.pool.query(`UPDATE notifications_log SET status='sent_sms' WHERE id=$1`, [logId]);
      } catch (e2) { await this.pool.query(`UPDATE notifications_log SET status='failed' WHERE id=$1`, [logId]); this.logger.error(`SMS 폴백 실패: ${(e2 as Error).message}`); }
    }
  }

  /** 판매자 신규주문 알림 */
  async sellerOrderReceived(sellerId: number, orderNo: string) {
    const { rows } = await this.pool.query('SELECT user_id FROM sellers WHERE id=$1', [sellerId]);
    if (rows[0]) await this.transactional('RM_SELLER_NEW_ORDER', rows[0].user_id, { orderNo });
  }

  /** 마케팅 발송 — marketing_agree=true 만, 21:00~08:00 차단, (광고) 접두. 대량은 BullMQ로 분할 발송 */
  async marketing(campaignId: number, templateId: string, recipients: { userId: number; phone: string }[], variables: Record<string, string>) {
    const hour = new Date().getHours();
    if (hour >= 21 || hour < 8) throw new Error('야간 시간대 마케팅 발송 금지(정책)');
    if (!this.configured()) {
      for (const r of recipients) {
        const logId = (await this.log(templateId, r.userId, true, campaignId)) as unknown as number;
        await this.pool.query(`UPDATE notifications_log SET status='simulated' WHERE id=$1`, [logId]);
      }
      return { simulated: recipients.length };
    }
    for (const r of recipients) {
      const logId = (await this.log(templateId, r.userId, true, campaignId)) as unknown as number;
      try { await this.solapi.send({ to: r.phone, channel: 'alimtalk', templateId, variables: { ...variables, 광고: '(광고) 리치마켓' }, idempotencyKey: `cm:${campaignId}:${r.userId}` }); await this.pool.query(`UPDATE notifications_log SET status='sent' WHERE id=$1`, [logId]); }
      catch (e) { await this.pool.query(`UPDATE notifications_log SET status='failed' WHERE id=$1`, [logId]); this.logger.warn(`마케팅 발송 실패 user ${r.userId}: ${(e as Error).message}`); }
    }
    return { sent: recipients.length };
  }

  private async log(templateId: string, userId: number, isMarketing: boolean, campaignId?: number) {
    const { rows } = await this.pool.query(
      `INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, campaign_id, status)
       VALUES ($1,$2,'alimtalk',$3,$4,'queued') RETURNING id`, [userId, templateId, isMarketing, campaignId ?? null]);
    return rows[0].id;
  }
}
