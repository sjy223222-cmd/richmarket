import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SupportService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async think(userId: number, q: string) {
    const s = String(q || '').trim();
    if (s.length < 2) throw new BadRequestException('문의 내용을 입력해 주세요');
    let r: { answer: string; intent: string; confidence: number; escalated: boolean };
    if (/주문|배송|언제|어디/.test(s)) r = await this.onOrder(userId);
    else if (/환불|취소|반품|파손|불량/.test(s)) r = { answer: '환불·취소·반품 접수를 도와드립니다.\n① 주문내역 → 해당 주문 → 취소/반품 요청\n② 파손·불량은 사진 첨부 시 즉시 접수\n③ 정산 연계 환불은 관리자 확인이 필요해 관리자에게 실시간 보고했습니다. 1영업일 내 알림톡 발송됩니다.', intent: 'refund', confidence: 0.9, escalated: true };
    else if (/쿠폰/.test(s)) r = await this.onCoupon(userId);
    else if (/배달|치킨|떡볶이|도시락|카페/.test(s)) r = { answer: '🛵 리치배달은 부천 원미구 5개 입점 가게(굽네치킨·나연이네·디저트39·한솥도시락·싱싱한청과)와 운영 중입니다. 각 메뉴의 [조리정보]에서 원산지·유기농·사입기간을 확인할 수 있습니다.', intent: 'delivery', confidence: 0.85, escalated: false };
    else if (/원산지|유기농|소비기한|알레르기/.test(s)) r = { answer: '전 메뉴에 원산지·유기농 여부·사입(입고) 기간·조리시간·알레르기·보관법이 의무 표기됩니다. 소비기한 임박 상품은 D-day 배지로 표시합니다.', intent: 'labeling', confidence: 0.9, escalated: false };
    else if (/적립|포인트|리워드/.test(s)) r = { answer: '적립금은 구매확정 1% · 후기 사진 2,000원 · 리치배달 3%입니다. 마이페이지 → 적립금 탭에서 확인하세요.', intent: 'points', confidence: 0.85, escalated: false };
    else if (/아바타|피팅|사이즈/.test(s)) r = { answer: 'AI 피팅룸에서 실측 수치로 AI 모델을 만들고 의류를 입혀볼 수 있습니다. 결과에 추천 사이즈가 표시됩니다.', intent: 'fitting', confidence: 0.85, escalated: false };
    else r = { answer: '죄송합니다, 이 문의는 AI 상담원 자동 답변이 어렵습니다.\n관리자에게 실시간 보고되었으며, 담당자 확인 후 알림톡으로 회신드립니다.', intent: 'other', confidence: 0.3, escalated: true };
    const { rows } = await this.pool.query(
      `INSERT INTO support_chats (user_id, question, answer, intent, confidence, escalated) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [userId, s.slice(0, 300), r.answer, r.intent, r.confidence, r.escalated]);
    if (r.escalated) {
      await this.pool.query(
        "INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, status) VALUES ($1,'RM_REPORT_WEEKLY','alimtalk',false,'queued')", [userId]);
    }
    return Object.assign({ id: Number(rows[0].id) }, r);
  }

  private async onOrder(userId: number) {
    const { rows } = await this.pool.query(
      `SELECT o.total, o.status, o.created_at, s.name AS store FROM delivery_orders o JOIN delivery_stores s ON s.id=o.store_id WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 1`, [userId]);
    if (rows.length) {
      const o = rows[0];
      return { answer: `주문 확인: ${o.store} (${Number(o.total).toLocaleString()}원)\n상태: ${o.status}\n주문: ${new Date(o.created_at).toLocaleString('ko-KR')}\n진행 상황은 🛵 배달 메뉴에서 실시간 확인됩니다.`, intent: 'order_status', confidence: 0.95, escalated: false };
    }
    return { answer: '최근 배달 주문 기록이 없습니다. 🛵 배달 메뉴에서 주문해 보세요.', intent: 'order_status', confidence: 0.6, escalated: false };
  }

  private async onCoupon(userId: number) {
    const { rows } = await this.pool.query(
      `SELECT c.title, c.discount_type, c.discount_value FROM user_coupons uc JOIN coupons c ON c.id=uc.coupon_id WHERE uc.user_id=$1 AND uc.used=false`, [userId]);
    const list = rows.map(r => `· ${r.title} (${r.discount_type === 'percent' ? r.discount_value + '%' : Number(r.discount_value).toLocaleString() + '원'})`).join('\n');
    return { answer: rows.length ? `보유 쿠폰 ${rows.length}개입니다.\n${list}\n마이페이지 → 쿠폰함에서 확인하세요.` : '보유 쿠폰이 없습니다. 메인 쿠폰 슬라이드에서 다운로드하세요!', intent: 'coupon', confidence: 0.95, escalated: false };
  }

  async myHistory(userId: number) {
    return (await this.pool.query('SELECT id, question, answer, intent, escalated, resolved, created_at FROM support_chats WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30', [userId])).rows;
  }

  async adminFeed(sinceId?: number) {
    const since = sinceId && Number(sinceId) > 0 ? Number(sinceId) : 0;
    const { rows } = await this.pool.query(
      `SELECT c.*, u.name AS user_name, u.email AS user_email FROM support_chats c LEFT JOIN users u ON u.id=c.user_id WHERE c.id > $1 ORDER BY c.created_at ASC LIMIT 100`, [since]);
    const { rows: st } = await this.pool.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE escalated AND NOT resolved)::int AS escalated_open, count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS last24 FROM support_chats`);
    return { items: rows, stats: st[0] };
  }

  async resolve(id: number, note: string) {
    const c = (await this.pool.query('SELECT * FROM support_chats WHERE id=$1', [id])).rows[0];
    if (!c) throw new NotFoundException('상담 기록을 찾을 수 없습니다');
    const { rows } = await this.pool.query('UPDATE support_chats SET resolved=true, admin_note=$2 WHERE id=$1 RETURNING *', [id, String(note || '').slice(0, 500)]);
    return { chat: rows[0] };
  }
}
