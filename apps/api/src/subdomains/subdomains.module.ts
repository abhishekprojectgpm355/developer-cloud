import { Body, Controller, Delete, Get, Module, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { SubdomainsService } from './subdomains.service';

@Controller('workspaces/:workspaceId/subdomains')
@UseGuards(AuthGuard)
class SubdomainsController {
  constructor(private readonly subdomains: SubdomainsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.subdomains.list(req.authSession!.user.id, workspaceId);
  }

  @Post()
  reserve(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string, @Body() body: { label?: unknown }) {
    return this.subdomains.reserve(req.authSession!.user.id, workspaceId, body?.label);
  }

  @Put(':id')
  configure(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string, @Param('id') id: string,
    @Body() body: { target?: unknown }) {
    return this.subdomains.configure(req.authSession!.user.id, workspaceId, id, body?.target);
  }

  @Put(':id/verification')
  verify(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string, @Param('id') id: string,
    @Body() body: { label?: unknown; value?: unknown }) {
    return this.subdomains.configureVerification(req.authSession!.user.id, workspaceId, id, body?.label, body?.value);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string, @Param('id') id: string) {
    return this.subdomains.remove(req.authSession!.user.id, workspaceId, id);
  }
}

@Module({ imports: [AuthModule, WorkspacesModule], controllers: [SubdomainsController], providers: [SubdomainsService] })
export class SubdomainsModule {}
