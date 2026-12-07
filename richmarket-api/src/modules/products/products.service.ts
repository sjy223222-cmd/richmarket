import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class ProductsService {
  private pool!: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  /** 상품 등록 — 입점 승인 판매자만. 등록 즉시 노출(스토어상품) */
  async create(sellerId: number, dto: { name: string; category: string; price: number; listPrice: number; shippingFee: number; options: string[]; emoji?: string }) {
    if (dto.price > dto.listPrice) throw new Error('판매가는 정가보다 낮아야 합니다');
    const discountRate = Math.max(1, Math.round((1 - dto.price / dto.listPrice) * 100));
    const { rows } = await this.pool.query(
      `INSERT INTO products (seller_id, name, category, price, list_price, discount_rate, shipping_fee, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'on_sale') RETURNING *`,
      [sellerId, dto.name, dto.category, dto.price, dto.listPrice, discountRate, dto.shippingFee]);
    const product = rows[0];
    for (const opt of dto.options) {
      await this.pool.query('INSERT INTO product_options (product_id, name, stock) VALUES ($1,$2,$3)', [product.id, opt, 100]);
    }
    return product;
  }

  async listBySeller(sellerId: number) {
    const { rows } = await this.pool.query('SELECT * FROM products WHERE seller_id=$1 AND status<>\'deleted\' ORDER BY id DESC', [sellerId]);
    return rows;
  }

  /** 상품명/가격은 주문 시점 스냅샷 저장을 위한 조회(orders.service 참조) */
  async findById(id: number) {
    const { rows } = await this.pool.query('SELECT * FROM products WHERE id=$1', [id]);
    return rows[0] ?? null;
  }

  /** 재고 차감 — Redis 분산락 또는 UPDATE ... WHERE stock>=qty 로 동시성 제어 */
  async decreaseStock(productId: number, optionId: number | null, qty: number) {
    const sql = optionId
      ? 'UPDATE product_options SET stock = stock - $3 WHERE id=$2 AND product_id=$1 AND stock >= $3'
      : 'UPDATE products SET stock = stock - $2 WHERE id=$1 AND stock >= $2';
    const params = optionId ? [productId, optionId, qty] : [productId, qty];
    const { rowCount } = await this.pool.query(sql, params);
    if (!rowCount) throw new Error('재고 부족');
  }
}
