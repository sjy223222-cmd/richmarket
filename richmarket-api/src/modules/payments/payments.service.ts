import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { TossPaymentsAdapter } from '../../adapters/toss-payments.adapter';
import { OrdersService } from '../orders/orders.service';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private pool!: Pool;
  constructor(
    private config: ConfigService,
    private toss: TossPaymentsAdapter,
    private orders: OrdersService,
  ) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  /** 5.2 시퀀스 4) — 승인. 서버가 보관한 주문 금액으로 검증(클라이언트 amount 불신뢰) */
  async confirmPayment(userId: number, input: { paymentKey: string; orderId: string /* = order_no */ }) {
    const { rows } = await this.pool.query(
      `SELECT o.* FROM orders o WHERE o.order_no=$1 AND o.buyer_id=$2`, [input.orderId, userId]);
    const order = rows[0];
    if (!order) throw new BadRequestException('주문을 찾을 수 없습니다');
    const result = await this.toss.confirm(input.paymentKey, input.orderId, order.total);
    await this.orders.markPaid(order.id, result.paymentKey);
    return result;
  }

  /** PG 웹훅 — 서버 상태와 대조, 불일치 시 outbound_events 적재(대사 대상) */
  async handleWebhook(payload: { eventType: string; paymentKey: string; orderId: string; status: string }) {
    const { rows } = await this.pool.query('SELECT o.*, p.status AS pay_status FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.order_no=$1', [payload.orderId]);
    const order = rows[0];
    if (!order) { this.logger.warn(`웹훅: 미지 주문 ${payload.orderId}`); return; }
    const serverPaid = order.status === 'paid';
    const pgPaid = payload.status === 'DONE';
    if (serverPaid !== pgPaid) {
      await this.pool.query(`INSERT INTO outbound_events (kind, payload) VALUES ('toss_webhook_mismatch', $1)`, [JSON.stringify(payload)]);
      this.logger.error(`상태 불일치 주문 ${order.order_no} — 대사 큐 적재`);
    }
  }
}
