import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

/** 판매자 입점 — 상태 머신: draft → pending → (관리자 심사) approved | rejected */
export type SellerStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended';

@Injectable()
export class SellersService {
  private pool!: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  /** 4단계 입점 신청서 제출 (설계서 4.1 sellers + seller_docs + seller_bank_accounts) */
  async apply(userId: number, app: {
    storeName: string; bizNo: string; uptae: string; cats: string[]; intro?: string;
    bank: string; bankNo: string; holder: string; cycle: string; erpLinked: boolean;
  }) {
    const s = await this.findByUserId(userId);
    if (!s) throw new NotFoundException('판매자 레코드가 없습니다 — 판매자 회원가입 필요');
    if (s.status !== 'draft' && s.status !== 'rejected') throw new BadRequestException('이미 심사중이거나 승인된 입점 신청이 있습니다');
    await this.pool.query(
      `UPDATE sellers SET store_name=$2, biz_no=$3, uptae=$4, cats=$5, intro=$6,
              bank=$7, bank_no=$8, holder=$9, cycle=$10, erp_linked=$11, status='pending', applied_at=now()
        WHERE id=$1`,
      [s.id, app.storeName, app.bizNo, app.uptae, app.cats, app.intro ?? null, app.bank, app.bankNo, app.holder, app.cycle, app.erpLinked]);
    return { status: 'pending' as const, message: '입점 신청이 접수되었습니다. 영업일 1~2일 내 심사 결과가 안내됩니다.' };
  }

  async findByUserId(userId: number) {
    const { rows } = await this.pool.query('SELECT * FROM sellers WHERE user_id=$1', [userId]);
    return rows[0] ?? null;
  }

  /** 승인 판매자만 통과 — 판매 API 보호용 */
  async assertApproved(sellerId: number) {
    const { rows } = await this.pool.query('SELECT status FROM sellers WHERE id=$1', [sellerId]);
    if (rows[0]?.status !== 'approved') throw new ForbiddenException('입점 승인된 판매자만 이용할 수 있습니다');
  }

  /** 예금주 실명검증(계좌 유효성 인증 연동 지점 — PG 계좌 인증 API or 뱅크샐러드 계열) */
  async verifyBankAccount(bankNo: string, holder: string): Promise<boolean> {
    // TODO: 실명검증 API 연동 (토스페이먼츠 계좌 유효성 인증 — 건당 50원, 공식 요금표 참조)
    return bankNo.length > 6 && holder.length > 1;
  }
}
