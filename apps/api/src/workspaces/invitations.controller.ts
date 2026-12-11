import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { TeamService } from './team.service';

@Controller('invitations')
@UseGuards(AuthGuard)
export class InvitationsController {
  constructor(private readonly teamService: TeamService) {}

  @Post('accept')
  accept(@Req() req: AuthenticatedRequest, @Body() body: { token?: unknown }) {
    return this.teamService.acceptInvitation(req.authSession!.user, body?.token);
  }

  @Post('decline')
  decline(@Req() req: AuthenticatedRequest, @Body() body: { token?: unknown }) {
    return this.teamService.declineInvitation(req.authSession!.user, body?.token);
  }
}
