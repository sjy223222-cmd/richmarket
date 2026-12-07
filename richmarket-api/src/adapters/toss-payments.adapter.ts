import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 토스페이먼츠 어댑터 (docs.tosspayments.com)
 * — 도메인 로직은 이 어댑터에 의존하지 않습니다. PG 교체 시 이 파일만 수정.
 * 환경변수: TOSS_SECRET_KEY
 */
export interface TossPaymentResult {
  paymentKey: string; orderId: string; orderName: string;
  totalAmount: number; status: 'DONE' | 'ABORTED' | 'CANCELED';
  approvedAt?: string; method?: string;
}

@Injectable()
export class TossPaymentsAdapter {
  private readonly base = 'https://api.tosspayments.com/v1';
  constructor(private config: ConfigService) {}

  private auth() {
    const key = this.config.get<string>('toss.secretKey');
    if (!key) throw new InternalServerErrorException('TOSS_SECRET_KEY 미설정');
    return 'Basic ' + Buffer.from(key + ':').toString('base64');
  }

  /** 5.2 시퀀스 4) — 승인. amount는 반드시 서버가 보관한 주문 금액을 넣을 것 */
  async confirm(paymentKey: string, orderId: string, amount: number): Promise<TossPaymentResult> {
    const res = await fetch(`${this.base}/payments/confirm`, {
      method: 'POST',
      headers: { Authorization: this.auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentKey, orderId, amount }),
    });
    const body = (await res.json()) as TossPaymentResult & { message?: string };
    if (!res.ok) throw new Error(`토스 승인 실패(${res.status}): ${body.message ?? JSON.stringify(body)}`);
    return body;
  }

  /** 전액 취소/환불 — idempotency 헤더로 이중취소 방지 */
  async cancel(paymentKey: string, reason: string, idempotencyKey: string): Promise<TossPaymentResult> {
    const res = await fetch(`${this.base}/payments/${paymentKey}/cancel`, {
      method: 'POST',
      headers: { Authorization: this.auth(), 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ cancelReason: reason }),
    });
    const body = (await res.json()) as TossPaymentResult & { message?: string };
    if (!res.ok) throw new Error(`토스 취소 실패(${res.status}): ${body.message ?? JSON.stringify(body)}`);
    return body;
  }
}
