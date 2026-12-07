import { Injectable, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

/** UsersService — pg Pool 직접 사용 골격(2기에서 TypeORM/Prisma로 승격 가능) */
export interface UserRow {
  id: number; email: string; password_hash: string | null; name: string; phone: string | null;
  role: 'user' | 'seller' | 'admin'; status: string; marketing_agree: boolean;
}

@Injectable()
export class UsersService implements OnModuleInit {
  private pool!: Pool;
  constructor(private config: ConfigService) {}
  async onModuleInit() {
    this.pool = new Pool({ connectionString: this.config.get<string>('db.url') });
  }
  async findByEmail(email: string): Promise<UserRow | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE email=$1', [email]);
    return rows[0] ?? null;
  }
  async findBySocial(provider: string, uid: string): Promise<UserRow | null> {
    const { rows } = await this.pool.query(
      'SELECT u.* FROM users u JOIN social_accounts s ON s.user_id=u.id WHERE s.provider=$1 AND s.provider_uid=$2', [provider, uid]);
    return rows[0] ?? null;
  }
  async create(dto: Record<string, unknown> & { passwordHash: string; marketingAgree: boolean }): Promise<UserRow> {
    const { rows } = await this.pool.query(
      `INSERT INTO users (email, password_hash, name, role, marketing_agree, agree_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [dto.email, dto.passwordHash, dto.name, dto.role, dto.marketingAgree, dto.agreeAt ?? null]);
    return rows[0];
  }
  async saveRefresh(userId: number, hash: string, ttlDays: number) {
    await this.pool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + make_interval(days => $3))`,
      [userId, hash, ttlDays]);
  }
  async revokeRefresh(userId: number) { await this.pool.query('DELETE FROM refresh_tokens WHERE user_id=$1', [userId]); }
  async updateMarketingAgree(userId: number, agree: boolean) {
    await this.pool.query('UPDATE users SET marketing_agree=$2, agree_at=$3 WHERE id=$1', [userId, agree, agree ? new Date() : null]);
  }
  /** 세그먼트 통계 — 항상 익명 집계만 반환(개인 식별 정보 반환 금지) */
  async profileStats() {
    const { rows } = await this.pool.query(
      `SELECT p.age_band, p.gender, p.region, count(*)::int AS n
       FROM user_profiles p JOIN users u ON u.id=p.user_id
       WHERE u.marketing_agree GROUP BY 1,2,3`);
    return rows;
  }
}
