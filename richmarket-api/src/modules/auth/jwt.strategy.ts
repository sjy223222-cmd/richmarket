import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private pool: Pool;
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('jwt.secret') ?? 'dev-secret',
    });
    this.pool = new Pool({ connectionString: config.get<string>('db.url') });
  }
  /** 토큰 검증 → 요청.user 주입(판매자는 sellerId 포함) */
  async validate(payload: { sub: number; email: string; role: string }) {
    const { rows } = await this.pool.query('SELECT id, email, role FROM users WHERE id=$1', [payload.sub]);
    const u = rows[0];
    if (!u) throw new UnauthorizedException('세션이 만료되었습니다');
    let sellerId: number | undefined;
    if (u.role === 'seller') {
      const s = await this.pool.query('SELECT id FROM sellers WHERE user_id=$1', [u.id]);
      sellerId = s.rows[0]?.id;
    }
    return { id: u.id, email: u.email, role: u.role, sellerId };
  }
}
