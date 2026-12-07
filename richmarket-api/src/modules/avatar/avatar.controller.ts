import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AvatarService } from './avatar.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/avatars')
@UseGuards(JwtAuthGuard)
export class AvatarController {
  constructor(private a: AvatarService) {}

  @Get() mine(@CurrentUser() u: AuthUser) { return this.a.mine(u.id); }

  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.a.create(u.id, b); }

  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.a.get(Number(id), u.id, u.role); }

  @Post(':id/tryon') tryon(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.a.tryon(Number(id), u.id, b); }

  @Get(':id/tryons') history(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.a.history(Number(id), u.id); }
}
