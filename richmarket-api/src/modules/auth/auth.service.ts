import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import argon2 from 'argon2';
import { UsersService } from '../users/users.service';
import { JoinDto, LoginDto } from './dto';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AuthService {
  constructor(
    private users: UsersService,
    private jwt: JwtService,
    private config: ConfigService,
  ) {}

  /** 회원가입 — 소비자: 프로필 수집 / 판매자: sellers.status=draft 로 생성 */
  async join(dto: JoinDto) {
    if (await this.users.findByEmail(dto.email)) throw new ConflictException('이미 가입된 이메일입니다');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.users.create({ ...dto, passwordHash, marketingAgree: !!dto.marketingAgree, agreeAt: dto.marketingAgree ? new Date() : null });
    return this.issueTokens(user);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findByEmail(dto.email);
    if (!user || !user.password_hash || !(await argon2.verify(user.password_hash, dto.password)))
      throw new UnauthorizedException('이메일 또는 비밀번호가 일치하지 않습니다');
    return this.issueTokens(user);
  }

  /** 소셜 로그인 — provider_uid 매칭, 없으면 이메일 기준 병합 플로우(4.2절) */
  async socialLogin(provider: string, providerUid: string, email: string) {
    const user = await this.users.findBySocial(provider, providerUid) ?? await this.users.findByEmail(email);
    if (!user) throw new UnauthorizedException('소셜 계정 연동 대상 회원이 없습니다');
    return this.issueTokens(user);
  }

  /** Access 15분 + Refresh 14일(회전) — refresh 원문은 sha256 해시로만 저장 */
  private async issueTokens(user: { id: number; email: string; role: string }) {
    const payload = { sub: user.id, email: user.email, role: user.role };
    const access = await this.jwt.signAsync(payload, { expiresIn: '15m' });
    const refresh = createHash('sha256').update(`${user.id}:${Date.now()}:${process.env.JWT_SECRET}`).digest('hex');
    await this.users.saveRefresh(user.id, refresh, this.config.get<number>('jwt.refreshTtlDays', 14));
    return { accessToken: access, refreshToken: refresh, user: { id: user.id, email: user.email, role: user.role } };
  }

  async logout(userId: number) { await this.users.revokeRefresh(userId); }
}
