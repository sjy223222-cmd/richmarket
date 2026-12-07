import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface AuthUser { id: number; email: string; role: 'user' | 'seller' | 'admin'; sellerId?: number }

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
