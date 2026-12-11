import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from './audit.service';
import { WorkspaceAuthzService, type WorkspaceRole } from './workspace-authz.service';
import { isUniqueConstraintError } from './workspace-validation';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ASSIGNABLE_ROLES: readonly WorkspaceRole[] = ['ADMIN', 'DEVELOPER', 'VIEWER'];

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function getInvitationTtlHours(): number {
  const raw = process.env.INVITATION_TTL_HOURS;
  if (!raw) return 72;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 720) return 72;
  return parsed;
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new BadRequestException('Email must be a string.');
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized.length < 3 || normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
    throw new BadRequestException('Invalid recipient email address.');
  }
  return normalized;
}

function validateAssignableRole(raw: unknown): Exclude<WorkspaceRole, 'OWNER'> {
  if (typeof raw !== 'string' || !ASSIGNABLE_ROLES.includes(raw as WorkspaceRole)) {
    throw new BadRequestException('Role must be ADMIN, DEVELOPER, or VIEWER.');
  }
  return raw as Exclude<WorkspaceRole, 'OWNER'>;
}

@Injectable()
export class TeamService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  async listMembers(userId: string, workspaceId: string, limit = 50, offset = 0) {
    await this.authz.requireMembership(userId, workspaceId);
    const boundedLimit = Math.min(Math.max(1, limit), 100);
    const boundedOffset = Math.max(0, offset);

    const prisma = await this.databaseService.getVerifiedClient();
    const [items, total] = await Promise.all([
      prisma.workspaceMember.findMany({
        where: { workspaceId },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: boundedLimit,
        skip: boundedOffset,
      }),
      prisma.workspaceMember.count({ where: { workspaceId } }),
    ]);

    return {
      items: items.map((m) => ({
        id: m.id,
        workspaceId: m.workspaceId,
        userId: m.userId,
        role: m.role,
        name: m.user.name,
        email: m.user.email,
        joinedAt: m.createdAt,
      })),
      total,
      limit: boundedLimit,
      offset: boundedOffset,
    };
  }

  async updateMemberRole(actorUserId: string, workspaceId: string, memberId: string, rawRole: unknown) {
    const actor = await this.authz.requireMembership(actorUserId, workspaceId, ['OWNER', 'ADMIN']);
    const nextRole = validateAssignableRole(rawRole);

    if (actor.role === 'ADMIN' && nextRole === 'ADMIN') {
      throw new ForbiddenException('ADMIN cannot assign ADMIN or OWNER roles.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findFirst({
        where: { id: memberId, workspaceId },
      });
      if (!target) {
        throw new NotFoundException('Workspace member not found.');
      }
      if (target.role === 'OWNER') {
        throw new ForbiddenException('Cannot demote workspace OWNER.');
      }
      if (actor.role === 'ADMIN' && target.role === 'ADMIN') {
        throw new ForbiddenException('ADMIN cannot manage another ADMIN.');
      }

      const updated = await tx.workspaceMember.update({
        where: { id: target.id },
        data: { role: nextRole },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId,
        action: 'member.role_changed',
        targetType: 'workspace_member',
        targetId: updated.id,
        metadata: { previousRole: target.role, nextRole },
      });

      return {
        id: updated.id,
        workspaceId: updated.workspaceId,
        userId: updated.userId,
        role: updated.role,
        name: updated.user.name,
        email: updated.user.email,
        joinedAt: updated.createdAt,
      };
    });
  }

  async removeMember(actorUserId: string, workspaceId: string, memberId: string) {
    const actor = await this.authz.requireMembership(actorUserId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();

    return prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findFirst({
        where: { id: memberId, workspaceId },
      });
      if (!target) {
        throw new NotFoundException('Workspace member not found.');
      }
      if (target.role === 'OWNER') {
        throw new ForbiddenException('Cannot remove workspace OWNER.');
      }
      if (actor.role === 'ADMIN' && target.role === 'ADMIN') {
        throw new ForbiddenException('ADMIN cannot remove another ADMIN.');
      }

      await tx.workspaceMember.delete({ where: { id: target.id } });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId,
        action: 'member.removed',
        targetType: 'workspace_member',
        targetId: target.id,
        metadata: { removedRole: target.role },
      });
      return { removed: true, memberId: target.id };
    });
  }

  async leaveWorkspace(actorUserId: string, workspaceId: string) {
    await this.authz.requireMembership(actorUserId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    return prisma.$transaction(async (tx) => {
      const member = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: actorUserId } },
      });
      if (!member) {
        throw new NotFoundException('Workspace member not found.');
      }
      if (member.role === 'OWNER') {
        const ownerCount = await tx.workspaceMember.count({
          where: { workspaceId, role: 'OWNER' },
        });
        if (ownerCount <= 1) {
          throw new ForbiddenException('Last workspace OWNER cannot leave the workspace.');
        }
      }

      await tx.workspaceMember.delete({ where: { id: member.id } });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId,
        action: 'member.left',
        targetType: 'workspace_member',
        targetId: member.id,
        metadata: { role: member.role },
      });
      return { left: true, workspaceId };
    });
  }

  async listInvitations(userId: string, workspaceId: string, limit = 50, offset = 0) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const boundedLimit = Math.min(Math.max(1, limit), 100);
    const boundedOffset = Math.max(0, offset);

    const prisma = await this.databaseService.getVerifiedClient();
    const [items, total] = await Promise.all([
      prisma.workspaceInvitation.findMany({
        where: { workspaceId },
        select: {
          id: true,
          workspaceId: true,
          recipientEmail: true,
          role: true,
          inviterUserId: true,
          status: true,
          expiresAt: true,
          createdAt: true,
          acceptedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: boundedLimit,
        skip: boundedOffset,
      }),
      prisma.workspaceInvitation.count({ where: { workspaceId } }),
    ]);

    const now = new Date();
    return {
      items: items.map((inv) => ({
        ...inv,
        status: inv.status === 'PENDING' && inv.expiresAt <= now ? 'EXPIRED' : inv.status,
      })),
      total,
      limit: boundedLimit,
      offset: boundedOffset,
    };
  }

  async createInvitation(actorUserId: string, workspaceId: string, body: { email?: unknown; role?: unknown }) {
    const actor = await this.authz.requireMembership(actorUserId, workspaceId, ['OWNER', 'ADMIN']);
    if (actor.workspace.status !== 'ACTIVE') {
      throw new ForbiddenException('Cannot invite members to an archived workspace.');
    }

    const recipientEmail = normalizeEmail(body?.email);
    const role = validateAssignableRole(body?.role);
    if (actor.role === 'ADMIN' && role === 'ADMIN') {
      throw new ForbiddenException('ADMIN cannot invite ADMIN or OWNER roles.');
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const ttlHours = getInvitationTtlHours();
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    const prisma = await this.databaseService.getVerifiedClient();

    try {
      const invitation = await prisma.$transaction(async (tx) => {
        // Expire any stale PENDING invitation for same recipient before creating
        await tx.workspaceInvitation.updateMany({
          where: {
            workspaceId,
            recipientEmail,
            status: 'PENDING',
            expiresAt: { lte: new Date() },
          },
          data: { status: 'EXPIRED' },
        });

        const existingMember = await tx.workspaceMember.findFirst({
          where: {
            workspaceId,
            user: { email: recipientEmail },
          },
        });
        if (existingMember) {
          throw new ConflictException('User is already a member of this workspace.');
        }

        const created = await tx.workspaceInvitation.create({
          data: {
            workspaceId,
            recipientEmail,
            role,
            inviterUserId: actorUserId,
            tokenHash,
            status: 'PENDING',
            expiresAt,
          },
          select: {
            id: true,
            workspaceId: true,
            recipientEmail: true,
            role: true,
            status: true,
            expiresAt: true,
            createdAt: true,
          },
        });

        await this.audit.record(tx, {
          workspaceId,
          actorUserId,
          action: 'invitation.created',
          targetType: 'workspace_invitation',
          targetId: created.id,
          metadata: { role },
        });

        return created;
      });

      const baseUrl = (process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
      return {
        ...invitation,
        invitationUrl: `${baseUrl}/invitations/accept?token=${rawToken}`,
      };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictException('An active pending invitation already exists for this recipient.');
      }
      throw err;
    }
  }

  async revokeInvitation(actorUserId: string, workspaceId: string, invitationId: string) {
    await this.authz.requireMembership(actorUserId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();

    return prisma.$transaction(async (tx) => {
      const inv = await tx.workspaceInvitation.findFirst({
        where: { id: invitationId, workspaceId },
      });
      if (!inv) {
        throw new NotFoundException('Invitation not found.');
      }
      if (inv.status !== 'PENDING') {
        throw new ConflictException(`Invitation cannot be revoked in status ${inv.status}.`);
      }

      const updated = await tx.workspaceInvitation.update({
        where: { id: inv.id },
        data: { status: 'REVOKED' },
        select: {
          id: true,
          workspaceId: true,
          recipientEmail: true,
          role: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId,
        action: 'invitation.revoked',
        targetType: 'workspace_invitation',
        targetId: inv.id,
      });

      return updated;
    });
  }

  async acceptInvitation(
    actorUser: { id: string; email: string; emailVerified: boolean },
    rawToken: unknown,
  ) {
    if (typeof rawToken !== 'string' || rawToken.trim().length < 16) {
      throw new BadRequestException('Invalid invitation token.');
    }
    if (!actorUser.emailVerified) {
      throw new ForbiddenException('Verified email ownership is required before accepting an invitation.');
    }

    const tokenHash = hashToken(rawToken.trim());
    const prisma = await this.databaseService.getVerifiedClient();
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const inv = await tx.workspaceInvitation.findUnique({
        where: { tokenHash },
        include: { workspace: true },
      });
      if (!inv) {
        throw new NotFoundException('Invitation not found or invalid.');
      }
      if (inv.recipientEmail.toLowerCase() !== actorUser.email.toLowerCase()) {
        throw new ForbiddenException('This invitation was issued to a different email address.');
      }
      if (inv.status === 'REVOKED') {
        throw new GoneException('This invitation has been revoked.');
      }
      if (inv.status === 'ACCEPTED' || inv.status === 'DECLINED') {
        throw new ConflictException(`This invitation has already been ${inv.status.toLowerCase()}.`);
      }
      if (inv.status === 'EXPIRED' || inv.expiresAt <= now) {
        if (inv.status === 'PENDING') {
          await tx.workspaceInvitation.update({
            where: { id: inv.id },
            data: { status: 'EXPIRED' },
          });
        }
        throw new GoneException('This invitation has expired.');
      }
      if (inv.workspace.status !== 'ACTIVE') {
        throw new ForbiddenException('Target workspace is not active.');
      }

      // Recheck inviter authorization at acceptance time
      const inviterMem = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId: inv.inviterUserId } },
      });
      if (!inviterMem || (inviterMem.role !== 'OWNER' && inviterMem.role !== 'ADMIN')) {
        throw new ForbiddenException('Inviter is no longer authorized to grant workspace access.');
      }
      if (inviterMem.role === 'ADMIN' && inv.role === 'ADMIN') {
        throw new ForbiddenException('Invitation role exceeds inviter authority.');
      }

      // Atomic status transition prevents concurrent double acceptance
      const claimed = await tx.workspaceInvitation.updateMany({
        where: {
          id: inv.id,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
        data: {
          status: 'ACCEPTED',
          acceptedAt: now,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Invitation is no longer available.');
      }

      const existingMem = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId: actorUser.id } },
      });
      if (existingMem) {
        throw new ConflictException('You are already a member of this workspace.');
      }

      const member = await tx.workspaceMember.create({
        data: {
          workspaceId: inv.workspaceId,
          userId: actorUser.id,
          role: inv.role,
        },
      });

      await this.audit.record(tx, {
        workspaceId: inv.workspaceId,
        actorUserId: actorUser.id,
        action: 'invitation.accepted',
        targetType: 'workspace_member',
        targetId: member.id,
        metadata: { role: inv.role },
      });

      return {
        accepted: true,
        workspaceId: inv.workspaceId,
        workspaceName: inv.workspace.name,
        role: member.role,
      };
    });
  }

  async declineInvitation(actorUser: { id: string; email: string }, rawToken: unknown) {
    if (typeof rawToken !== 'string' || rawToken.trim().length < 16) {
      throw new BadRequestException('Invalid invitation token.');
    }
    const tokenHash = hashToken(rawToken.trim());
    const prisma = await this.databaseService.getVerifiedClient();

    return prisma.$transaction(async (tx) => {
      const inv = await tx.workspaceInvitation.findUnique({
        where: { tokenHash },
      });
      if (!inv) {
        throw new NotFoundException('Invitation not found or invalid.');
      }
      if (inv.recipientEmail.toLowerCase() !== actorUser.email.toLowerCase()) {
        throw new ForbiddenException('This invitation was issued to a different email address.');
      }
      if (inv.status !== 'PENDING') {
        throw new ConflictException(`Invitation is already ${inv.status.toLowerCase()}.`);
      }

      await tx.workspaceInvitation.update({
        where: { id: inv.id },
        data: { status: 'DECLINED' },
      });

      return { declined: true };
    });
  }
}
