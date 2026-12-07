import { createHmac, randomUUID } from 'node:crypto';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 솔라피(Solapi) 알림톡 어댑터 — developers.solapi.com
 * 단가: 알림톡 13원(1~9,999건) → 1만 건 이상 10원 → 10만 건 이상 8원 (VAT 별도, 월평 누적 구간)
 * 전제: 카카오 비즈니스 채널 개설 → 솔라피 연동 → 템플릿 검수 완료
 * 정책: 광고성은 (광고) 접두 + 수신거부 안내, 야간(21:00~08:00) 발송 금지, 수신동의자만
 */
export type MessageChannel = 'alimtalk' | 'friendtalk' | 'sms' | 'lms';

@Injectable()
export class SolapiAdapter {
  private readonly base = 'https://api.solapi.com/messages/v4/send-many/detail';
  constructor(private config: ConfigService) {}

  private headers(now: string, salt: string) {
    const key = this.config.get<string>('solapi.apiKey');
    const secret = this.config.get<string>('solapi.apiSecret');
    if (!key || !secret) throw new InternalServerErrorException('SOLAPI 키 미설정');
    const signature = createHmac('sha256', secret).update(`${now}.${salt}`).digest('hex');
    return { Authorization: `HMAC-SHA256 apiKey=${key}, date=${now}, salt=${salt}, signature=${signature}`, 'Content-Type': 'application/json' };
  }

  /** 단건/소량 발송. 대량(수천 건 이상)은 send-many 그룹 API + BullMQ 큐 사용(§7 캠페인) */
  async send(input: { to: string; channel: MessageChannel; templateId?: string; variables?: Record<string, string>; text?: string; idempotencyKey: string }) {
    const pfId = this.config.get<string>('solapi.pfId');
    const now = new Date().toISOString();
    const salt = randomUUID();
    const msg: Record<string, unknown> = { to: input.to.replace(/-/g, '') };
    if (input.channel === 'alimtalk') {
      msg.kakaoOptions = { pfId, templateId: input.templateId, variables: input.variables ?? {} };
    } else {
      msg.from = this.config.get<string>('solapi.senderNo');
      msg.text = input.text ?? '';
    }
    const res = await fetch(this.base, { method: 'POST', headers: this.headers(now, salt), body: JSON.stringify({ messages: [msg] }) });
    if (!res.ok) throw new Error(`솔라피 발송 실패(${res.status}): ${await res.text()}`);
    return (await res.json()) as { groupId: string };
  }
}
