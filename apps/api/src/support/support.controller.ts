import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  PlatformAdminGuard,
  PlatformRoles,
  type PlatformAdminRequest,
} from '../admin/platform-admin.guard';
import { SupportService } from './support.service';

@Controller()
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('workspaces/:workspaceId/support/tickets')
  @UseGuards(AuthGuard)
  listWorkspaceTickets(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.supportService.listWorkspaceTickets(workspaceId, req.authSession!.user.id);
  }

  @Post('workspaces/:workspaceId/support/tickets')
  @UseGuards(AuthGuard)
  createTicket(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      category: string;
      subject: string;
      description: string;
      relatedResourceId?: string;
    },
  ) {
    return this.supportService.createTicket(workspaceId, req.authSession!.user.id, body);
  }

  @Get('workspaces/:workspaceId/support/tickets/:ticketId')
  @UseGuards(AuthGuard)
  getTicket(
    @Param('workspaceId') workspaceId: string,
    @Param('ticketId') ticketId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.supportService.getWorkspaceTicket(workspaceId, req.authSession!.user.id, ticketId);
  }

  @Post('workspaces/:workspaceId/support/tickets/:ticketId/messages')
  @UseGuards(AuthGuard)
  addCustomerReply(
    @Param('workspaceId') workspaceId: string,
    @Param('ticketId') ticketId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { body: string },
  ) {
    return this.supportService.addCustomerReply(
      workspaceId,
      req.authSession!.user.id,
      ticketId,
      body.body,
    );
  }

  @Get('admin/support/tickets')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listAdminTickets() {
    return this.supportService.listAllTicketsAdmin();
  }

  @Post('admin/support/tickets/:ticketId/reply')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  adminReply(
    @Req() req: PlatformAdminRequest,
    @Param('ticketId') ticketId: string,
    @Body() body: { body: string; status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' },
  ) {
    return this.supportService.adminReplyAndUpdateStatus(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      ticketId,
      body,
    );
  }
}
