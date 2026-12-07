import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** 리치 ERP(erp.richfamily.kr) 연동 어댑터 — 설계서 8장 계약 참조 */
@Injectable()
export class ErpAdapter {
  constructor(private config: ConfigService) {}
  private get base() { return this.config.get<string>('erp.baseUrl')!; }
  private headers() { return { Authorization: `Bearer ${this.config.get('erp.apiKey')}`, 'Content-Type': 'application/json' }; }

  /** 세그먼트 대상 수 집계 — 마케팅 수신동의자만 카운트(개인정보 이전 없음) */
  async segmentCount(q: { age?: string; gender?: string; region?: string; cats?: string[] }): Promise<number> {
    const url = new URL(`${this.base}/api/v1/db/segment/count`);
    Object.entries(q).forEach(([k, v]) => v && url.searchParams.set(k, Array.isArray(v) ? v.join(',') : String(v)));
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error(`ERP 세그먼트 조회 실패(${res.status})`);
    const body = (await res.json()) as { consented_target: number };
    return body.consented_target;
  }

  /** 캠페인 발송 요청(비동기 큐) — 멱등키 필수 */
  async sendCampaign(payload: { segmentId: string; channel: string; templateId: string; scheduleAt?: string; idempotencyKey: string }) {
    const res = await fetch(`${this.base}/api/v1/db/campaigns`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`ERP 캠페인 발송 실패(${res.status})`);
    return (await res.json()) as { campaignId: string };
  }

  /** 주문 전환 역전송(UTM 캠페인 → ROAS 산출) */
  async reportConversion(payload: { campaignId: string; orderNo: string; amount: number }) {
    await fetch(`${this.base}/api/v1/db/campaigns/${payload.campaignId}/conversions`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(payload),
    });
  }
}
