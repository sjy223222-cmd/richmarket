import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { ProductsService } from '../products/products.service';
import { NotificationsService } from '../notifications/notifications.service';

/** 설계서 4.3 — 판매자별로 order 분할 생성(데모 원칙과 동일) */
export const ORDER_FLOW = ['paid', 'preparing', 'shipped', 'delivered', 'confirmed'] as const;
export type OrderStatus = (typeof ORDER_FLOW)[number] | 'canceled';

@Injectable()
export class OrdersService {
  private pool!: Pool;
  constructor(
    private config: ConfigService,
    private products: ProductsService,
    private notify: NotificationsService,
  ) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  /** 주문 생성(pending) — 결제 금액은 서버가 계산해 반환(클라이언트 금액 신뢰 금지, 5.2절) */
  async create(userId: number, items: { productId: number; optionId?: number; qty: number }[]) {
    let sub = 0; const lines: Array<{ productId: number; name: string; price: number; qty: number; sellerId: number | null; shippingFee: number }> = [];
    for (const it of items) {
      const p = await this.products.findById(it.productId);
      if (!p || p.status !== 'on_sale') throw new NotFoundException(`상품 ${it.productId} 을(를) 판매중이 아닙니다`);
      sub += p.price * it.qty;
      lines.push({ productId: p.id, name: p.name, price: p.price, qty: it.qty, sellerId: p.seller_id, shippingFee: p.shipping_fee });
    }
    const shippingFee = sub >= 30000 ? 0 : 3000;
    const orderNo = 'RM' + Date.now() + Math.floor(Math.random() * 90 + 10);
    const { rows } = await this.pool.query(
      `INSERT INTO orders (order_no, buyer_id, status, total, shipping_fee) VALUES ($1,$2,'pending',$3,$4) RETURNING *`,
      [orderNo, userId, sub + shippingFee, shippingFee]);
    const order = rows[0];
    for (const l of lines) {
      await this.pool.query(
        `INSERT INTO order_items (order_id, seller_id, product_id, name_snapshot, price_snapshot, qty)
         VALUES ($1,$2,$3,$4,$5,$6)`, [order.id, l.sellerId, l.productId, l.name, l.price, l.qty]);
    }
    return { order, lines, amount: sub + shippingFee };
  }

  /** 결제 승인 성공 후 호출 — 상태 전이 + 재고 차감 + 알림톡 */
  async markPaid(orderId: number, pgTid: string) {
    const { rows } = await this.pool.query(`UPDATE orders SET status='paid', paid_at=now() WHERE id=$1 AND status='pending' RETURNING *`, [orderId]);
    if (!rows.length) throw new BadRequestException('이미 처리된 주문입니다(멱등 보장)');
    const order = rows[0];
    const { rows: items } = await this.pool.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
    for (const it of items) await this.products.decreaseStock(it.product_id, null, it.qty);
    await this.pool.query(`INSERT INTO payments (order_id, pg_provider, pg_tid, amount, status) VALUES ($1,'toss',$2,$3,'paid')`, [orderId, pgTid, order.total]);
    await this.notify.transactional('ORDER_PAID', order.buyer_id, { orderNo: order.order_no, amount: order.total.toLocaleString('ko-KR') + '원' });
    // 판매자별 신규주문 알림
    const sellerIds = [...new Set(items.map(i => i.seller_id).filter(Boolean))] as number[];
    for (const s of sellerIds) await this.notify.sellerOrderReceived(s, order.order_no);
    return order;
  }

  /** 판매자 상태 전이: paid→preparing→shipped→delivered (구매확정은 구매자가 수행) */
  async advance(orderId: number, sellerId: number) {
    const { rows } = await this.pool.query(
      `SELECT o.* FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=$1 AND i.seller_id=$2`, [orderId, sellerId]);
    const order = rows[0];
    if (!order) throw new NotFoundException('해당 판매자의 주문이 아닙니다');
    const next = ORDER_FLOW[ORDER_FLOW.indexOf(order.status as never) + 1];
    if (!next || next === 'confirmed') throw new BadRequestException('더 이상 전이할 상태가 없습니다(구매확정은 구매자 수행)');
    await this.pool.query('UPDATE orders SET status=$2 WHERE id=$1', [orderId, next]);
    await this.notify.transactional(next === 'shipped' ? 'ORDER_SHIPPED' : 'ORDER_' + next.toUpperCase(), order.buyer_id, { orderNo: order.order_no });
    return { status: next };
  }

  /** 구매확정 — 5% 리치머니 적립 + 정산 대상 편입(7장) */
  async confirm(userId: number, orderNo: string) {
    const { rows } = await this.pool.query(`SELECT * FROM orders WHERE order_no=$1 AND buyer_id=$2 AND status='delivered'`, [orderNo, userId]);
    const order = rows[0];
    if (!order) throw new NotFoundException('구매확정 가능한 주문이 없습니다(배송완료 상태 필요)');
    await this.pool.query(`UPDATE orders SET status='confirmed', confirmed_at=now() WHERE id=$1`, [order.id]);
    const point = Math.round(order.total * 0.05);
    await this.pool.query(
      `INSERT INTO points_ledger (user_id, type, amount, reason, ref_order_id) VALUES ($1,'earn',$2,'구매확정 적립',$3)`, [userId, point, order.id]);
    return { point, status: 'confirmed' };
  }

  async listByBuyer(userId: number) {
    const { rows } = await this.pool.query('SELECT * FROM orders WHERE buyer_id=$1 ORDER BY created_at DESC', [userId]);
    return rows;
  }
}
