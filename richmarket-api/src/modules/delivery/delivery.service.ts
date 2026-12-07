import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

export const DELIVERY_FLOW = ['accepted', 'cooking', 'rider_assigned', 'delivering', 'done'] as const;

@Injectable()
export class DeliveryService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async stores() {
    return (await this.pool.query(
      'SELECT s.*, (SELECT count(*) FROM delivery_menus m WHERE m.store_id=s.id)::int AS menus FROM delivery_stores s ORDER BY s.id')).rows;
  }

  async detail(id: number) {
    const st = (await this.pool.query('SELECT * FROM delivery_stores WHERE id=$1', [id])).rows[0];
    if (!st) throw new NotFoundException('가게를 찾을 수 없습니다');
    const menus = (await this.pool.query('SELECT * FROM delivery_menus WHERE store_id=$1 ORDER BY id', [id])).rows;
    return { store: st, menus };
  }

  async createOrder(userId: number, dto: {
    storeId: number; items: { menuId: number; qty: number }[];
    addr: string; phone: string; request?: string; doorFree?: boolean;
  }) {
    const st = (await this.pool.query('SELECT * FROM delivery_stores WHERE id=$1 AND status=$2', [dto.storeId, 'open'])).rows[0];
    if (!st) throw new NotFoundException('영업중인 가게가 아닙니다');
    if (!dto.items?.length) throw new BadRequestException('주문 항목이 비었습니다');
    if (!dto.addr || dto.addr.length < 5) throw new BadRequestException('배달 주소를 확인해 주세요');
    if (!/^\d{2,3}-?\d{3,4}-?\d{4}$/.test((dto.phone || '').replace(/-/g, '-'))) throw new BadRequestException('전화번호 형식을 확인해 주세요');
    const ids = dto.items.map(i => i.menuId);
    const { rows: menus } = await this.pool.query('SELECT * FROM delivery_menus WHERE id = ANY($1)', [ids]);
    const byId = new Map(menus.map(m => [Number(m.id), m]));
    let subtotal = 0;
    const items = dto.items.map(i => {
      const m = byId.get(Number(i.menuId));
      if (!m) throw new BadRequestException('존재하지 않는 메뉴입니다');
      if (Number(m.store_id) !== Number(dto.storeId)) throw new BadRequestException('다른 가게 메뉴가 섞였습니다');
      const qty = Math.max(1, Math.floor(i.qty || 1));
      subtotal += Number(m.price) * qty;
      return { name: m.name, price: m.price, qty };
    });
    if (subtotal < st.min_order) throw new BadRequestException(`최소 주문금액 ${Number(st.min_order).toLocaleString()}원 이상이어야 합니다`);
    const total = subtotal + Number(st.delivery_fee);
    const rider = ['김라이더', '이라이더', '박라이더'][Number(dto.storeId) % 3];
    const { rows } = await this.pool.query(
      `INSERT INTO delivery_orders (user_id, store_id, items_json, subtotal, delivery_fee, total, addr, phone, request, door_free, rider, eta_min)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [userId, dto.storeId, JSON.stringify(items), subtotal, st.delivery_fee, total, dto.addr, dto.phone, dto.request || '', !!dto.doorFree, rider, st.eta_min]);
    const { rows: u } = await this.pool.query('SELECT id FROM users WHERE id=$1', [rows[0].user_id]);
    await this.pool.query(
      "INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, status) VALUES ($1,'RM_DELIVERY_ACCEPTED','alimtalk',false,'queued')", [userId]);
    return { order: rows[0], flow: DELIVERY_FLOW };
  }

  async myOrders(userId: number) {
    return (await this.pool.query(
      `SELECT o.*, s.name AS store_name FROM delivery_orders o JOIN delivery_stores s ON s.id=o.store_id
        WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 50`, [userId])).rows;
  }

  async adminOrders() {
    return (await this.pool.query(
      `SELECT o.*, s.name AS store_name, u.name AS user_name, u.phone AS user_phone
         FROM delivery_orders o JOIN delivery_stores s ON s.id=o.store_id JOIN users u ON u.id=o.user_id
        ORDER BY o.created_at DESC LIMIT 100`)).rows;
  }

  async advance(id: number, status: string) {
    const idx = DELIVERY_FLOW.indexOf(status as any);
    if (idx < 0) throw new BadRequestException('알 수 없는 상태입니다');
    const cur = (await this.pool.query('SELECT * FROM delivery_orders WHERE id=$1', [id])).rows[0];
    if (!cur) throw new NotFoundException('주문을 찾을 수 없습니다');
    const curIdx = DELIVERY_FLOW.indexOf(cur.status as any);
    if (idx !== curIdx + 1) throw new BadRequestException(`현재 상태(${cur.status})에서 '${status}'로 바로 전이할 수 없습니다`);
    const rider = status === 'rider_assigned' && !cur.rider ? '김라이더' : cur.rider;
    const { rows } = await this.pool.query(
      'UPDATE delivery_orders SET status=$2, updated_at=now(), rider=$3 WHERE id=$1 RETURNING *', [id, status, rider]);
    if (status === 'delivering' || status === 'done') {
      await this.pool.query(
        "INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, status) VALUES ($1,'RM_DELIVERY_STATUS','alimtalk',false,'queued')", [cur.user_id]);
    }
    return { order: rows[0], flow: DELIVERY_FLOW };
  }

  async stats() {
    const r = (await this.pool.query(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status='done')::int AS done,
      count(*) FILTER (WHERE status IN ('accepted','cooking'))::int AS cooking,
      COALESCE(sum(total) FILTER (WHERE created_at > now() - interval '7 days'),0) AS week_sales FROM delivery_orders`)).rows[0];
    return r;
  }
}
