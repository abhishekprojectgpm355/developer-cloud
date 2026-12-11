import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';

@Injectable()
export class WorkspaceAuthzService {
  constructor(private readonly databaseService: DatabaseService) {}

  async requireMembership(userId: string, workspaceId: string, allowedRoles?: readonly WorkspaceRole[]) {
    const prisma = await this.databaseService.getVerifiedClient();
    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
      include: {
        workspace: true,
      },
    });

    if (!membership) {
      throw new NotFoundException('Workspace not found.');
    }

    if (allowedRoles && !allowedRoles.includes(membership.role as WorkspaceRole)) {
      throw new ForbiddenException('Insufficient workspace permissions.');
    }

    return membership;
  }

  async requireProject(workspaceId: string, projectId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        workspaceId,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found.');
    }
    return project;
  }

  async requireEnvironment(workspaceId: string, projectId: string, environmentId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const environment = await prisma.environment.findFirst({
      where: {
        id: environmentId,
        projectId,
        workspaceId,
      },
    });
    if (!environment) {
      throw new NotFoundException('Environment not found.');
    }
    return environment;
  }
}
