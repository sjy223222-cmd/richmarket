import { IsEmail, IsIn, IsOptional, IsString, Matches, MinLength } from 'class-validator';

export class JoinDto {
  @IsString() name!: string;
  @IsEmail({ require_tld: false }) email!: string;
  @IsString() @MinLength(4) password!: string;
  @IsIn(['user', 'seller']) role!: 'user' | 'seller';
  /** 판매자인 경우 */
  @IsOptional() @IsString() storeName?: string;
  /** 소비자 프로필(DB마케팅 세그먼트용, 익명 통계만 사용) */
  @IsOptional() @IsIn(['male', 'female']) gender?: 'male' | 'female';
  @IsOptional() @IsString() ageBand?: string;
  @IsOptional() @IsString() region?: string;
  @IsOptional() marketingAgree?: boolean;
}

export class LoginDto {
  @IsEmail({ require_tld: false }) email!: string;
  @IsString() password!: string;
}

export class SocialLoginDto {
  @IsIn(['kakao', 'naver', 'google']) provider!: 'kakao' | 'naver' | 'google';
  @IsString() accessToken!: string;
}

export class UpdateMarketingAgreeDto {
  @Matches(/^(true|false)$/) agree!: 'true' | 'false';
}
