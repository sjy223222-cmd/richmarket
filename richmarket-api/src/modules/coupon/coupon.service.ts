import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CouponService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async list() {
    return (await this.pool.query(
      `SELECT c.*, u.name AS store_name FROM coupons c JOIN users u ON u.id=c.user_id
        WHERE c.status='active' ORDER BY c.created_at ASC LIMIT 15`)).rows;
  }

  async mine(userId: number) {
    return (await this.pool.query(
      'SELECT * FROM coupons WHERE user_id=$1 AND status=\'active\' ORDER BY created_at ASC', [userId])).rows;
  }

  async create(userId: number, dto: any) {
    const { rows: cnt } = await this.pool.query(
      "SELECT count(*)::int AS c FROM coupons WHERE user_id=$1 AND status='active'", [userId]);
    if (cnt[0].c >= 5) throw new BadRequestException('쿠폰은 판매자당 최대 5개까지 등록할 수 있습니다 (현재 ' + cnt[0].c + '개)');
    if (!dto.title || String(dto.title).trim().length < 2) throw new BadRequestException('쿠폰 제목을 확인해 주세요');
    const dv = Number(dto.discount_value);
    if (!dv || dv <= 0) throw new BadRequestException('할인 값을 확인해 주세요');
    const type = dto.discount_type === 'percent' ? 'percent' : 'amount';
    if (type === 'percent' && (dv < 1 || dv > 90)) throw new BadRequestException('할인율은 1~90% 사이로 설정해 주세요');
    const { rows } = await this.pool.query(
      `INSERT INTO coupons (user_id, title, discount_type, discount_value, min_order, max_uses, color, bg_color, message, valid_until)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [userId, String(dto.title).slice(0, 80), type, dv, Number(dto.min_order) || 0, Number(dto.max_uses) || 100,
       dto.color || '#E4232D', dto.bg_color || '#FFF3D6', String(dto.message || '').slice(0, 100), dto.valid_until || null]);
    return { coupon: rows[0] };
  }

  async update(id: number, userId: number, dto: any) {
    const c = (await this.pool.query('SELECT * FROM coupons WHERE id=$1', [id])).rows[0];
    if (!c) throw new NotFoundException('쿠폰을 찾을 수 없습니다');
    if (Number(c.user_id) !== Number(userId)) throw new ForbiddenException('내 쿠폰이 아닙니다');
    const { rows } = await this.pool.query(
      `UPDATE coupons SET title=$2, discount_type=$3, discount_value=$4, min_order=$5, color=$6, bg_color=$7, message=$8, valid_until=$9 WHERE id=$1 RETURNING *`,
      [id, dto.title ?? c.title, dto.discount_type ?? c.discount_type, dto.discount_value ?? c.discount_value,
       dto.min_order ?? c.min_order, dto.color ?? c.color, dto.bg_color ?? c.bg_color, dto.message ?? c.message, dto.valid_until ?? c.valid_until]);
    return { coupon: rows[0] };
  }

  async remove(id: number, userId: number) {
    const c = (await this.pool.query('SELECT * FROM coupons WHERE id=$1', [id])).rows[0];
    if (!c) throw new NotFoundException('쿠폰을 찾을 수 없습니다');
    if (Number(c.user_id) !== Number(userId)) throw new ForbiddenException('내 쿠폰이 아닙니다');
    await this.pool.query("UPDATE coupons SET status='deleted' WHERE id=$1", [id]);
    return { ok: true };
  }

  async download(id: number, userId: number) {
    const c = (await this.pool.query("SELECT * FROM coupons WHERE id=$1 AND status='active'", [id])).rows[0];
    if (!c) throw new NotFoundException('쿠폰을 찾을 수 없습니다');
    if (c.max_uses && Number(c.used_count) >= c.max_uses) throw new BadRequestException('발급 수량이 마감되었습니다');
    const dup = (await this.pool.query('SELECT id FROM user_coupons WHERE user_id=$1 AND coupon_id=$2', [userId, id])).rows[0];
    if (dup) throw new BadRequestException('이미 받은 쿠폰입니다');
    const code = 'RICH-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    const { rows } = await this.pool.query(
      'INSERT INTO user_coupons (user_id, coupon_id, code) VALUES ($1,$2,$3) RETURNING *', [userId, id, code]);
    await this.pool.query('UPDATE coupons SET used_count=used_count+1 WHERE id=$1', [id]);
    return { issued: rows[0], coupon: c };
  }

  async myCoupons(userId: number) {
    return (await this.pool.query(
      `SELECT uc.code, uc.used, uc.issued_at, c.title, c.discount_type, c.discount_value, c.min_order, c.valid_until, u.name AS store_name
        FROM user_coupons uc JOIN coupons c ON c.id=uc.coupon_id JOIN users u ON u.id=c.user_id
        WHERE uc.user_id=$1 ORDER BY uc.issued_at DESC`, [userId])).rows;
  }
}
