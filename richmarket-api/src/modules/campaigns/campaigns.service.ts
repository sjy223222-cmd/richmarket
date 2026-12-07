import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { ErpAdapter } from '../../adapters/erp.adapter';

/** 설계서 8장 — 리치 ERP 연동 DB마케팅(ERP 연동 판매자 한정) */
@Injectable()
export class CampaignsService {
  private pool!: Pool;
  constructor(private config: ConfigService, private erp: ErpAdapter) {
    this.pool = new Pool({ connectionString: config.get<string>('db.url') });
  }

  private async assertErpLinked(sellerId: number) {
    const { rows } = await this.pool.query('SELECT erp_linked FROM sellers WHERE id=$1', [sellerId]);
    if (!rows[0]) throw new NotFoundException('판매자를 찾을 수 없습니다');
    if (!rows[0].erp_linked) throw new ForbiddenException('ERP 연동 후 이용할 수 있습니다');
  }

  async segmentCount(sellerId: number, q: { age?: string; gender?: string; region?: string; cats?: string[] }) {
    await this.assertErpLinked(sellerId);
    return { estimated: await this.erp.segmentCount(q) };
  }

  async send(sellerId: number, dto: { name: string; channel: 'alimtalk' | 'sms' | 'email'; templateId: string; segment: { age?: string; gender?: string; region?: string; cats?: string[] }; message: string }) {
    await this.assertErpLinked(sellerId);
    const segId = `seg_${Buffer.from(JSON.stringify(dto.segment)).toString('base64url').slice(0, 12)}`;
    const erp = await this.erp.sendCampaign({ segmentId: segId, channel: dto.channel, templateId: dto.templateId, idempotencyKey: `cm:${sellerId}:${dto.name}:${Date.now()}` });
    const { rows } = await this.pool.query(
      `INSERT INTO campaigns (seller_id, name, channel, template_id, segment_json, message, erp_campaign_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'sent') RETURNING *`,
      [sellerId, dto.name, dto.channel, dto.templateId, JSON.stringify(dto.segment), dto.message, erp.campaignId]);
    return rows[0];
  }

  async result(sellerId: number, campaignId: number) {
    const { rows } = await this.pool.query('SELECT * FROM campaign_results WHERE campaign_id=$1 AND seller_id=$2', [campaignId, sellerId]);
    return rows[0] ?? { campaignId, note: 'ERP 리포트 수신 전 — 전환 트래킹 데이터 집계중' };
  }

  async history(sellerId: number) {
    const { rows } = await this.pool.query('SELECT * FROM campaigns WHERE seller_id=$1 ORDER BY created_at DESC', [sellerId]);
    return rows;
  }
}
