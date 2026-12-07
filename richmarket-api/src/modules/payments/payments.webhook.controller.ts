import { Controller, Post, RawBody, Headers, ForbiddenException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service';

@Controller('api/v1/payments/webhook')
export class PaymentsWebhookController {
  constructor(private payments: PaymentsService, private config: ConfigService) {}

  @Post()
  async tossWebhook(@Headers('toss-signature') sig: string, @RawBody() raw: Buffer) {
    // 서명 검증(토스 웹훅 서명키) — 위조 차단
    const secret = this.config.get<string>('toss.webhookSecret') ?? '';
    const expected = createHmac('sha512', secret).update(raw).digest('base64');
    if (!sig || sig !== expected) throw new ForbiddenException('웹훅 서명 불일치');
    await this.payments.handleWebhook(JSON.parse(raw.toString('utf8')));
    return { ok: true };
  }
}
