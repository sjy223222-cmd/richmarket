import { BadRequestException, Body, Controller, Get, Param, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { PrototypesService } from './prototypes.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { ROLES_KEY, RolesGuard } from '../../common/guards/roles.guard';

type Action = 'approve' | 'reject' | 'hide' | 'restore';

@Controller('api/v1/prototypes')
export class PrototypesController {
  constructor(private proto: PrototypesService) {}

  @Get() list() { return this.proto.listOpen(); }

  @Get(':id') detail(@Param('id') id: string) { return this.proto.detail(Number(id)); }

  @UseGuards(JwtAuthGuard)
  @Get(':id/me') detailMine(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.proto.detail(Number(id), u.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Get(':id/recruit-message') recruit(
    @Param('id') id: string, @Query('age') age?: string, @Query('region') region?: string) {
    return this.proto.recruitMessage(Number(id), { age: age || undefined, region: region || undefined });
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/interest') interest(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.proto.expressInterest(Number(id), u.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/sample') sample(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.proto.requestSample(Number(id), u.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/review') review(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() b: { rating: number; content: string; photoData?: string }) {
    return this.proto.writeReview(Number(id), u.id, b);
  }

  @UseGuards(JwtAuthGuard)
  @Post('reviews/:id/report') report(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() b: { reason?: string }) {
    return this.proto.reportReview(Number(id), u.id, b.reason || '');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Post(':id/select-recruits') selectRecruits(@Param('id') id: string, @Body() b: { limit?: number; age?: string; region?: string }) {
    return this.proto.selectRecruits(Number(id), Number(b.limit) || 10, { age: b.age || undefined, region: b.region || undefined });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Get('admin/weekly-report') weekly() { return this.proto.weeklyReport(); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Get('admin/lists') adminLists() { return this.proto.adminLists(); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Post('reviews/:id/decision') decide(@Param('id') id: string, @Body() b: { action?: Action; approve?: boolean }) {
    const action: Action | undefined = b.action || (b.approve === false ? 'reject' : b.approve === true ? 'approve' : undefined);
    if (!action) throw new BadRequestException('action 필드가 필요합니다');
    return this.proto.decideReview(Number(id), action);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Post('samples/:id/ship') ship(@Param('id') id: string, @Body() b: { trackingNo: string }) {
    return this.proto.shipSample(Number(id), b.trackingNo);
  }
}
