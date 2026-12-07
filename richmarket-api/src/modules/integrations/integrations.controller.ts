import { Body, Controller, Get, Post } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

/** 외부 연동 상태(공개) + 제휴 유입 귀속(공개) — 키 존재 여부만 노출, 값은 절대 반환하지 않음 */
@Controller('api/v1/integrations')
export class IntegrationsController {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: this.config.get<string>('db.url') }); }

  @Get('status')
  status() {
    const has = (k: string) => !!this.config.get<string>(k);
    return {
      toss: { clientKey: has('toss.clientKey'), secretKey: has('toss.secretKey'), mode: has('toss.secretKey') ? 'live' : 'simulation' },
      solapi: { apiKey: has('solapi.apiKey'), pfId: has('solapi.pfId'), mode: has('solapi.apiKey') ? 'live' : 'simulation' },
      erp: { baseUrl: has('erp.baseUrl'), mode: has('erp.baseUrl') ? 'live' : 'simulation' },
      note: 'mode=live는 키 설정 시 자동 전환. 키 미설정 항목은 시뮬레이션 동작',
    };
  }

  /** 제휴 유입 귀속 — 체크아웃 시 프론트가 보관한 접속 코드를 주문에 부착(1회성, 기귀속 주문 불변) */
  @Post('aff-track')
  async track(@Body() b: { code?: string; orderNo?: string }) {
    if (!b.code || !b.orderNo) return { attributed: false, note: 'code/orderNo 필요' };
    const a = (await this.pool.query('SELECT id FROM affiliates WHERE code=$1 AND status=$2', [b.code, 'active'])).rows[0];
    if (!a) return { attributed: false, note: '유효하지 않은 제휴 코드' };
    const { rowCount } = await this.pool.query(
      'UPDATE orders SET affiliate_id=$1 WHERE order_no=$2 AND affiliate_id IS NULL', [String(a.id), b.orderNo]);
    return { attributed: !!rowCount, affiliateId: a.id };
  }
}
