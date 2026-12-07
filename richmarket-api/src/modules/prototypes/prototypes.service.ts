import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

/** 신뢰도 = 60 + 승인후기수×4 + (평균별점−3)×10, 50~99 clamp */
export const trustScore = (approvedCnt: number, avg: number | null) =>
  Math.max(50, Math.min(99, Math.round(60 + approvedCnt * 4 + (avg ? (avg - 3) * 10 : 0))));

@Injectable()
export class PrototypesService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  async listOpen() {
    const { rows } = await this.pool.query(
      'SELECT c.*, s.store_name AS maker, (SELECT count(*) FROM proto_reviews r WHERE r.campaign_id=c.id AND r.status=$1)::int AS review_cnt FROM proto_campaigns c LEFT JOIN sellers s ON s.id=c.seller_id WHERE c.status=$2 ORDER BY c.created_at DESC',
      ['approved', 'open']);
    return rows;
  }

  async detail(id: number, userId?: number) {
    const c = (await this.pool.query(
      'SELECT c.*, s.store_name AS maker FROM proto_campaigns c LEFT JOIN sellers s ON s.id=c.seller_id WHERE c.id=$1', [id])).rows[0];
    if (!c) throw new NotFoundException('시제품을 찾을 수 없습니다');
    const reviews = (await this.pool.query(
      "SELECT r.id, r.rating, r.content, r.photo_url, r.created_at, u.name AS author FROM proto_reviews r JOIN users u ON u.id=r.user_id WHERE r.campaign_id=$1 AND r.status='approved' ORDER BY r.created_at DESC", [id])).rows;
    const pendingCnt = (await this.pool.query(
      "SELECT count(*)::int AS n FROM proto_reviews WHERE campaign_id=$1 AND status='pending'", [id])).rows[0].n;
    const tr = (await this.pool.query(
      "SELECT count(*)::int AS n, COALESCE(avg(rating),0) AS avg FROM proto_reviews WHERE campaign_id=$1 AND status='approved'", [id])).rows[0];
    const trust = { approvedCnt: tr.n, avgRating: Number(Number(tr.avg).toFixed(1)), score: trustScore(tr.n, tr.n ? Number(tr.avg) : null) };
    let mySample: string | null = null, myInterest = false, myReview: string | null = null;
    if (userId) {
      const s = (await this.pool.query('SELECT status FROM sample_requests WHERE campaign_id=$1 AND user_id=$2', [id, userId])).rows[0];
      mySample = s ? s.status : null;
      const rv = (await this.pool.query('SELECT status FROM proto_reviews WHERE campaign_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1', [id, userId])).rows[0];
      myReview = rv ? rv.status : null;
      myInterest = !!(await this.pool.query('SELECT 1 FROM proto_interests WHERE campaign_id=$1 AND user_id=$2', [id, userId])).rowCount;
    }
    return { campaign: c, reviews, pendingCnt, trust, mySample, myInterest, myReview };
  }

  async expressInterest(campaignId: number, userId: number) {
    const c = (await this.pool.query("SELECT * FROM proto_campaigns WHERE id=$1 AND status='open'", [campaignId])).rows[0];
    if (!c) throw new NotFoundException('진행중인 시제품이 아닙니다');
    const { rowCount } = await this.pool.query(
      'INSERT INTO proto_interests (campaign_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [campaignId, userId]);
    if (rowCount) {
      await this.pool.query('UPDATE proto_campaigns SET investor_cnt=investor_cnt+1 WHERE id=$1', [campaignId]);
      await this.pool.query(
        "INSERT INTO outbound_events (kind, payload) VALUES ('ir_send_scheduled', $1)",
        [JSON.stringify({ campaignId, userId, note: 'IR 자료 이메일 발송 예약' })]);
    }
    return { registered: !!rowCount, investorCount: c.investor_cnt + (rowCount ? 1 : 0) };
  }

  async requestSample(campaignId: number, userId: number) {
    const c = (await this.pool.query('SELECT id, status, sample_left FROM proto_campaigns WHERE id=$1', [campaignId])).rows[0];
    if (!c) throw new NotFoundException('시제품을 찾을 수 없습니다');
    if (c.status !== 'open') throw new BadRequestException('종료된 시제품입니다');
    const dup = await this.pool.query('SELECT 1 FROM sample_requests WHERE campaign_id=$1 AND user_id=$2', [campaignId, userId]);
    if (dup.rowCount) throw new BadRequestException('이미 신청했습니다');
    const { rows } = await this.pool.query('UPDATE proto_campaigns SET sample_left=sample_left-1 WHERE id=$1 AND sample_left>0 RETURNING sample_left', [campaignId]);
    if (!rows.length) throw new BadRequestException('샘플이 모두 소진되었습니다');
    await this.pool.query('INSERT INTO sample_requests (campaign_id, user_id) VALUES ($1,$2)', [campaignId, userId]);
    return { requested: true, samplesLeft: rows[0].sample_left };
  }

  async writeReview(campaignId: number, userId: number, dto: { rating: number; content: string; photoData?: string }) {
    if (dto.rating < 1 || dto.rating > 5) throw new BadRequestException('평점은 1~5입니다');
    const sr = (await this.pool.query('SELECT status FROM sample_requests WHERE campaign_id=$1 AND user_id=$2', [campaignId, userId])).rows[0];
    if (!sr) throw new ForbiddenException('샘플 체험자만 후기를 작성할 수 있습니다');
    const prev = await this.pool.query('SELECT status FROM proto_reviews WHERE campaign_id=$1 AND user_id=$2', [campaignId, userId]);
    if (prev.rowCount && ['pending', 'approved'].includes(prev.rows[0].status)) throw new BadRequestException('이미 후기를 작성했습니다 — 승인 심사 중이거나 완료되었습니다');
    let photoUrl: string | null = null;
    if (dto.photoData) {
      const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dto.photoData);
      if (!m) throw new BadRequestException('이미지 data URL 형식이 아닙니다');
      if (m[2].length > 3_000_000) throw new BadRequestException('이미지가 너무 큽니다 (최대 약 2MB)');
      const dir = path.join(process.cwd(), 'uploads');
      fs.mkdirSync(dir, { recursive: true });
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const fn = `rev_${campaignId}_${Date.now()}.${ext}`;
      fs.writeFileSync(path.join(dir, fn), Buffer.from(m[2], 'base64'));
      photoUrl = `/uploads/${fn}`;
    }
    await this.pool.query(
      "INSERT INTO proto_reviews (campaign_id, user_id, rating, content, photo_url, status) VALUES ($1,$2,$3,$4,$5,'pending') ON CONFLICT (campaign_id, user_id) DO UPDATE SET rating=EXCLUDED.rating, content=EXCLUDED.content, photo_url=EXCLUDED.photo_url, status='pending', created_at=now()",
      [campaignId, userId, dto.rating, dto.content, photoUrl]);
    return { submitted: true, status: 'pending', photoUrl, note: '관리자 승인 후 노출되며 적립금 2,000원이 지급됩니다' };
  }

  async decideReview(reviewId: number, action: 'approve' | 'reject' | 'hide' | 'restore') {
    if (!Number.isInteger(reviewId) || reviewId < 1) throw new BadRequestException('잘못된 후기 ID입니다');
    const r = (await this.pool.query('SELECT * FROM proto_reviews WHERE id=$1', [reviewId])).rows[0];
    if (!r) throw new NotFoundException('후기를 찾을 수 없습니다');
    if (action === 'approve') {
      if (r.status !== 'pending') throw new BadRequestException('승인 대기 상태가 아닙니다');
      await this.pool.query("UPDATE proto_reviews SET status='approved', reviewed_at=now() WHERE id=$1", [reviewId]);
      await this.pool.query("UPDATE sample_requests SET status='review_done' WHERE campaign_id=$1 AND user_id=$2", [r.campaign_id, r.user_id]);
      await this.pool.query("INSERT INTO points_ledger (user_id, type, amount, reason) VALUES ($1,'earn',2000,'시제품 체험후기 승인')", [r.user_id]);
      await this.pool.query(
        "INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, status) VALUES ($1,'RM_REVIEW_APPROVED','alimtalk',false,'queued')", [r.user_id]);
      return { id: reviewId, status: 'approved', point: 2000 };
    }
    if (action === 'reject') {
      if (r.status !== 'pending') throw new BadRequestException('승인 대기 상태가 아닙니다');
      await this.pool.query("UPDATE proto_reviews SET status='rejected', reviewed_at=now() WHERE id=$1", [reviewId]);
      return { id: reviewId, status: 'rejected', point: 0, note: '작성자는 재작성 가능' };
    }
    if (action === 'hide') {
      if (!['approved', 'reported'].includes(r.status)) throw new BadRequestException('숨김은 승인/신고 상태에서만 가능합니다');
      await this.pool.query("UPDATE proto_reviews SET status='hidden', reviewed_at=now() WHERE id=$1", [reviewId]);
      return { id: reviewId, status: 'hidden' };
    }
    // restore
    if (!['hidden', 'reported'].includes(r.status)) throw new BadRequestException('복원은 숨김/신고 상태에서만 가능합니다');
    await this.pool.query("UPDATE proto_reviews SET status='approved', report_reason=NULL, reviewed_at=now() WHERE id=$1", [reviewId]);
    return { id: reviewId, status: 'approved', note: '신고 해제·원복' };
  }

  async reportReview(reviewId: number, userId: number, reason: string) {
    if (!Number.isInteger(reviewId) || reviewId < 1) throw new BadRequestException('잘못된 후기 ID입니다');
    const r = (await this.pool.query("SELECT * FROM proto_reviews WHERE id=$1 AND status='approved'", [reviewId])).rows[0];
    if (!r) throw new NotFoundException('신고 대상 승인 후기가 없습니다');
    await this.pool.query("UPDATE proto_reviews SET status='reported', report_reason=$2 WHERE id=$1", [reviewId, reason || '']);
    return { reported: true, note: '접수된 후기는 관리자 확인 전까지 비공개 처리됩니다' };
  }

  private async segmentFilter(seg: { age?: string; region?: string }) {
    const cols = (await this.pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='users'")).rows.map(r => String(r.column_name));
    const pick = (...cands: string[]) => cands.find(x => cols.includes(x)) || null;
    const consentCol = pick('marketing_agree', 'marketing_agreed', 'marketing_consent', 'agree');
    const ageCol = pick('age_band', 'ageband', 'age');
    const regionCol = pick('region', 'area', 'sido');
    const conds = ["role='user'"]; const params: any[] = [];
    if (consentCol) conds.push(`(${consentCol}::text IN ('true','t','1','y','yes'))`);
    if (seg.age && ageCol) { params.push(`%${seg.age}%`); conds.push(`${ageCol}::text LIKE $${params.length}`); }
    if (seg.region && regionCol) { params.push(`%${seg.region}%`); conds.push(`${regionCol}::text LIKE $${params.length}`); }
    return { where: conds.join(' AND '), params };
  }

  async selectRecruits(campaignId: number, limit: number, seg: { age?: string; region?: string }) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('인원은 1~100명');
    const c = (await this.pool.query("SELECT * FROM proto_campaigns WHERE id=$1 AND status='open'", [campaignId])).rows[0];
    if (!c) throw new NotFoundException('진행중인 시제품이 아닙니다');
    const take = Math.min(limit, c.sample_left);
    if (take < 1) throw new BadRequestException('샘플 잔여가 없습니다');
    const f = await this.segmentFilter(seg);
    const sel = (await this.pool.query(
      `SELECT id, name, email FROM users WHERE ${f.where} ORDER BY created_at LIMIT ${take}`, f.params)).rows;
    let added = 0;
    for (const u of sel) {
      const r = await this.pool.query(
        'INSERT INTO sample_requests (campaign_id, user_id) VALUES ($1,$2) ON CONFLICT (campaign_id, user_id) DO NOTHING', [campaignId, u.id]);
      added += r.rowCount ?? 0;
    }
    if (added) await this.pool.query('UPDATE proto_campaigns SET sample_left=sample_left-$1 WHERE id=$2 AND sample_left>=$1', [added, campaignId]);
    await this.pool.query(
      "INSERT INTO outbound_events (kind, payload) VALUES ('recruit_selected', $1)",
      [JSON.stringify({ campaignId, segment: seg, selected: sel.length, added })]);
    return { campaignId, segment: seg, selected: sel.map((u, i) => ({ no: i + 1, name: u.name, email: u.email })),
      requested: added, samplesLeft: c.sample_left - added, note: '선정 회원은 샘플 신청(requested) 상태로 등록되어 발송 대기열에 들어갑니다' };
  }

  async weeklyReport() {
    const rv = (await this.pool.query(`SELECT
      count(*) FILTER (WHERE status='approved' AND reviewed_at > now()-interval '7 days')::int AS approved,
      count(*) FILTER (WHERE status='rejected' AND reviewed_at > now()-interval '7 days')::int AS rejected,
      count(*) FILTER (WHERE status='hidden' AND reviewed_at > now()-interval '7 days')::int AS hidden,
      count(*) FILTER (WHERE status='reported')::int AS reported_open,
      count(*)::int AS total FROM proto_reviews`)).rows[0];
    const smp = (await this.pool.query("SELECT count(*)::int AS n FROM sample_requests WHERE created_at > now()-interval '7 days'")).rows[0].n;
    const reasons = (await this.pool.query("SELECT report_reason, count(*)::int AS n FROM proto_reviews WHERE report_reason IS NOT NULL AND report_reason<>'' GROUP BY report_reason ORDER BY n DESC LIMIT 3")).rows;
    const lines = [
      '[리치마켓 운영] 주간 후기·신고 리포트 (최근 7일)',
      '',
      `• 후기 승인 ${rv.approved}건 / 반려 ${rv.rejected}건 / 숨김 ${rv.hidden}건`,
      `• 신고 접수 대기 ${rv.reported_open}건 (누적 후기 ${rv.total}건)`,
      `• 신규 샘플 신청 ${smp}건`,
    ];
    if (reasons.length) lines.push('', '• 주요 신고 사유: ' + reasons.map(r => `${r.report_reason} ${r.n}건`).join(' · '));
    lines.push('', '※ 24시간 내 미처리 신고는 숨김 우선 처리를 권장합니다.');
    const message = lines.join('\n');
    await this.pool.query(
      "INSERT INTO outbound_events (kind, payload) VALUES ('alimtalk_template', $1)",
      [JSON.stringify({ templateId: 'RM_REPORT_WEEKLY', stats: rv, message })]);
    return { templateId: 'RM_REPORT_WEEKLY', stats: { ...rv, newSamples: smp, topReasons: reasons }, message, note: '매주 월요일 09:00 운영 담당자 알림톡 발송 예정(스케줄러 연계)' };
  }

  async recruitMessage(campaignId: number, seg: { age?: string; region?: string }) {
    const c = (await this.pool.query(
      'SELECT c.*, s.store_name AS maker FROM proto_campaigns c LEFT JOIN sellers s ON s.id=c.seller_id WHERE c.id=$1', [campaignId])).rows[0];
    if (!c) throw new NotFoundException('시제품을 찾을 수 없습니다');
    const f = await this.segmentFilter(seg);
    const est = (await this.pool.query(`SELECT count(*)::int AS n FROM users WHERE ${f.where}`, f.params)).rows[0].n;
    const target = `${seg.age ? seg.age + '대' : '전연령'} · ${seg.region || '전국'} · 예상 발송 ${est.toLocaleString()}명 (마케팅 수신 동의 기준)`;
    const message = [
      '[리치마켓 시제품 체험단 모집]',
      `${c.maker || '개발사'} '${c.name}' 무료 체험단을 모집합니다.`,
      '',
      `• 대상: ${target}`,
      `• 인원: 잔여 샘플 ${c.sample_left}명 (선착순 마감)`,
      '• 조건: 수령 후 7일 이내 체험후기 작성 (사진 1장 권장) → 승인 시 적립금 2,000원 지급',
      `• 신청 방법: 리치마켓 > 시제품 랩 > ${c.name}`,
      `• 모집 마감: D-${c.days}`,
      '',
      '※ 후기는 관리자 승인 후 노출되며 신고 접수 시 비공개 전환됩니다. 투자 관심 등록도 별도로 모집합니다 (IR 자료 발송).',
    ].join('\n');
    await this.pool.query(
      "INSERT INTO outbound_events (kind, payload) VALUES ('alimtalk_template', $1)",
      [JSON.stringify({ templateId: 'RM_PRO_RECRUIT', campaignId, segment: seg, estimated: est, message })]);
    return { templateId: 'RM_PRO_RECRUIT', segment: seg, estimated: est, message, note: '알림톡 사전 검수 후 발송 대상' };
  }

  async adminLists() {
    const trust = (await this.pool.query(
      `SELECT c.seller_id, s.store_name, count(r.id) FILTER (WHERE r.status='approved')::int AS approved_cnt,
              COALESCE(avg(r.rating) FILTER (WHERE r.status='approved'), 0) AS avg_rating
       FROM proto_campaigns c JOIN sellers s ON s.id=c.seller_id
       LEFT JOIN proto_reviews r ON r.campaign_id=c.id
       WHERE c.seller_id IS NOT NULL GROUP BY c.seller_id, s.store_name ORDER BY c.seller_id`)).rows;
    const sales = (await this.pool.query(
      `SELECT oi.seller_id, count(DISTINCT o.id)::int AS total_orders,
              count(DISTINCT o.id) FILTER (WHERE o.status='canceled')::int AS canceled,
              count(DISTINCT o.id) FILTER (WHERE o.status IN ('delivered','confirmed') AND o.delivered_at IS NOT NULL AND o.paid_at IS NOT NULL)::int AS delivered_n,
              count(DISTINCT o.id) FILTER (WHERE o.status IN ('delivered','confirmed') AND o.delivered_at IS NOT NULL AND o.paid_at IS NOT NULL AND o.delivered_at - o.paid_at > interval '72 hours')::int AS delayed
       FROM order_items oi JOIN orders o ON o.id=oi.order_id GROUP BY oi.seller_id`)).rows;
    const sm = new Map(sales.map(x => [Number(x.seller_id), x]));
    trust.forEach(t => {
      const v = sm.get(Number(t.seller_id));
      t.total_orders = v ? v.total_orders : 0;
      t.return_rate = v && v.total_orders >= 5 ? Math.round(v.canceled / v.total_orders * 100) : null;
      t.delay_rate = v && v.delivered_n >= 5 ? Math.round(v.delayed / v.delivered_n * 100) : null;
      let base = 60 + t.approved_cnt * 4 + (t.approved_cnt ? (Number(t.avg_rating) - 3) * 10 : 0);
      if (t.return_rate != null) base -= Math.round(t.return_rate * 0.5);
      if (t.delay_rate != null) base -= Math.round(t.delay_rate * 0.5);
      t.score = Math.max(50, Math.min(99, Math.round(base)));
    });
    return {
      samples: (await this.pool.query(
        'SELECT sr.*, c.name AS proto, u.email, u.name AS user_name FROM sample_requests sr JOIN proto_campaigns c ON c.id=sr.campaign_id JOIN users u ON u.id=sr.user_id ORDER BY sr.created_at DESC')).rows,
      interests: (await this.pool.query(
        'SELECT pi.*, c.name AS proto, u.email, u.name AS user_name FROM proto_interests pi JOIN proto_campaigns c ON c.id=pi.campaign_id JOIN users u ON u.id=pi.user_id ORDER BY pi.created_at DESC')).rows,
      reviews: (await this.pool.query(
        'SELECT r.id, r.campaign_id, c.name AS proto, u.name AS user_name, u.email, r.rating, r.content, r.photo_url, r.status, r.report_reason, r.created_at FROM proto_reviews r JOIN proto_campaigns c ON c.id=r.campaign_id JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC')).rows,
      sellerTrust: trust,
    };
  }

  async shipSample(id: number, trackingNo: string) {
    if (!Number.isInteger(id)) throw new BadRequestException('잘못된 샘플 요청 ID입니다');
    const { rows } = await this.pool.query(
      "UPDATE sample_requests SET status='shipped', tracking_no=$2, shipped_at=now() WHERE id=$1 AND status='requested' RETURNING user_id", [id, trackingNo]);
    if (rows[0]) {
      await this.pool.query(
        "INSERT INTO notifications_log (user_id, template_id, channel, is_marketing, status) VALUES ($1,'RM_ORDER_SHIPPED','alimtalk',false,'queued')", [rows[0].user_id]);
    }
    return { shipped: rows.length, trackingNo };
  }
}
