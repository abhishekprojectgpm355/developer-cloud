import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditService } from './audit.service';
import { CanonicalHierarchyController } from './canonical-hierarchy.controller';
import { InvitationsController } from './invitations.controller';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';
import { WorkspaceAuthzService } from './workspace-authz.service';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

@Module({
  imports: [AuthModule],
  controllers: [WorkspacesController, TeamController, InvitationsController, CanonicalHierarchyController],
  providers: [WorkspaceAuthzService, AuditService, WorkspacesService, TeamService],
  exports: [WorkspaceAuthzService, AuditService, WorkspacesService, TeamService],
})
export class WorkspacesModule {}
