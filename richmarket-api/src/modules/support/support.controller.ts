import { Body, Controller, Get, Param, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { SupportService } from './support.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { ROLES_KEY, RolesGuard } from '../../common/guards/roles.guard';

@Controller('api/v1/support')
export class SupportController {
  constructor(private sp: SupportService) {}

  @UseGuards(JwtAuthGuard)
  @Post('chat') chat(@CurrentUser() u: AuthUser, @Body() b: any) { return this.sp.think(u.id, b.q); }

  @UseGuards(JwtAuthGuard)
  @Get('my') my(@CurrentUser() u: AuthUser) { return this.sp.myHistory(u.id); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Get('admin/feed') feed(@Query('since') since: string) { return this.sp.adminFeed(Number(since)); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Post(':id/resolve') resolve(@Param('id') id: string, @Body() b: any) { return this.sp.resolve(Number(id), b.note); }
}
