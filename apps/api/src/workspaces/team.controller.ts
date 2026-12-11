import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AuditService } from './audit.service';
import { TeamService } from './team.service';

function parsePagination(limitRaw?: string, offsetRaw?: string): { limit: number; offset: number } {
  const limit = limitRaw ? Number(limitRaw) : 50;
  const offset = offsetRaw ? Number(offsetRaw) : 0;
  return {
    limit: Number.isFinite(limit) ? limit : 50,
    offset: Number.isFinite(offset) ? offset : 0,
  };
}

@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard)
export class TeamController {
  constructor(
    private readonly teamService: TeamService,
    private readonly auditService: AuditService,
  ) {}

  @Get('members')
  @Header('Cache-Control', 'no-store')
  listMembers(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
  ) {
    const { limit, offset } = parsePagination(limitRaw, offsetRaw);
    return this.teamService.listMembers(req.authSession!.user.id, workspaceId, limit, offset);
  }

  @Patch('members/:memberId')
  updateMemberRole(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('memberId') memberId: string,
    @Body() body: { role?: unknown },
  ) {
    return this.teamService.updateMemberRole(req.authSession!.user.id, workspaceId, memberId, body?.role);
  }

  @Delete('members/:memberId')
  removeMember(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('memberId') memberId: string,
  ) {
    return this.teamService.removeMember(req.authSession!.user.id, workspaceId, memberId);
  }

  @Post('leave')
  leaveWorkspace(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.teamService.leaveWorkspace(req.authSession!.user.id, workspaceId);
  }

  @Get('invitations')
  @Header('Cache-Control', 'no-store')
  listInvitations(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
  ) {
    const { limit, offset } = parsePagination(limitRaw, offsetRaw);
    return this.teamService.listInvitations(req.authSession!.user.id, workspaceId, limit, offset);
  }

  @Post('invitations')
  createInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { email?: unknown; role?: unknown },
  ) {
    return this.teamService.createInvitation(req.authSession!.user.id, workspaceId, body);
  }

  @Post('invitations/:invitationId/revoke')
  revokeInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.teamService.revokeInvitation(req.authSession!.user.id, workspaceId, invitationId);
  }

  @Get('audit-events')
  @Header('Cache-Control', 'no-store')
  listAuditEvents(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
  ) {
    const { limit, offset } = parsePagination(limitRaw, offsetRaw);
    return this.auditService.listAuditEvents(req.authSession!.user.id, workspaceId, limit, offset);
  }
}
