import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';

export interface ProductionFeatureGates {
  publicRegistration: boolean;
  objectStorage: boolean;
  postgresql: boolean;
  appAuth: boolean;
  staticHosting: boolean;
  containerHosting: boolean;
  trustedBuilds: boolean;
  arbitraryBuilds: false;
  directS3Writes: false;
  paidPlans: false;
  paymentCollection: false;
}

const DEFAULT_FEATURE_GATES: ProductionFeatureGates = {
  publicRegistration: false,
  objectStorage: true,
  postgresql: true,
  appAuth: true,
  staticHosting: true,
  containerHosting: true,
  trustedBuilds: true,
  arbitraryBuilds: false,
  directS3Writes: false,
  paidPlans: false,
  paymentCollection: false,
};

function hashBetaToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

@Injectable()
export class BetaService {
  constructor(private readonly databaseService: DatabaseService) {}

  async ensureBetaControl() {
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.platformBetaControl.findUnique({ where: { key: 'global' } });
    if (existing) return existing;
    return prisma.platformBetaControl.create({
      data: {
        key: 'global',
        inviteOnlyRegistration: process.env.INVITE_ONLY_REGISTRATION === 'true',
        requireVerifiedEmail: true,
        maxBetaUsers: 100,
        maxWorkspacesPerUser: 5,
        emergencyAdmissionFrozen: false,
        featureGatesJson: DEFAULT_FEATURE_GATES as never,
      },
    });
  }

  mergeFeatureGates(raw: unknown): ProductionFeatureGates {
    const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    return {
      publicRegistration: Boolean(obj.publicRegistration ?? DEFAULT_FEATURE_GATES.publicRegistration),
      objectStorage: Boolean(obj.objectStorage ?? DEFAULT_FEATURE_GATES.objectStorage),
      postgresql: Boolean(obj.postgresql ?? DEFAULT_FEATURE_GATES.postgresql),
      appAuth: Boolean(obj.appAuth ?? DEFAULT_FEATURE_GATES.appAuth),
      staticHosting: Boolean(obj.staticHosting ?? DEFAULT_FEATURE_GATES.staticHosting),
      containerHosting: Boolean(obj.containerHosting ?? DEFAULT_FEATURE_GATES.containerHosting),
      trustedBuilds: Boolean(obj.trustedBuilds ?? DEFAULT_FEATURE_GATES.trustedBuilds),
      // Permanently fail-closed capabilities in local preview
      arbitraryBuilds: false,
      directS3Writes: false,
      paidPlans: false,
      paymentCollection: false,
    };
  }

  async getPublicStatus() {
    const prisma = await this.databaseService.getVerifiedClient();
    const [ctrl, userCount, services] = await Promise.all([
      this.ensureBetaControl(),
      prisma.user.count(),
      prisma.serviceAvailabilityConfig.findMany({ orderBy: { resourceType: 'asc' } }),
    ]);

    return {
      mode: process.env.PLATFORM_RELEASE_MODE === 'production' ? 'production' : 'local-dev',
      inviteOnlyRegistration: ctrl.inviteOnlyRegistration,
      requireVerifiedEmail: ctrl.requireVerifiedEmail,
      betaCapacityReached: userCount >= ctrl.maxBetaUsers,
      maxBetaUsers: ctrl.maxBetaUsers,
      maxWorkspacesPerUser: ctrl.maxWorkspacesPerUser,
      emergencyAdmissionFrozen: ctrl.emergencyAdmissionFrozen,
      featureGates: this.mergeFeatureGates(ctrl.featureGatesJson),
      services: services.map((s) => ({
        resourceType: s.resourceType,
        state: s.state,
        message: s.message,
      })),
      freePlanLimits: {
        maxTotalResources: 10,
        objectStorage: '3 buckets / 1024 MiB enforced storage',
        postgresql: '2 databases / 512 MiB reserved storage / 256 MiB RAM / 500m CPU',
        appAuth: '1 instance / 256 MiB RAM / 250m CPU (100 users / 3 clients default)',
        staticHosting: '3 websites / 450 MiB storage',
        containerHosting: '1 app / 256 MiB RAM / 250m CPU (trusted fixtures only)',
      },
    };
  }

  async redeemBetaInvitation(rawToken: string, email: string, userId?: string) {
    if (typeof rawToken !== 'string' || rawToken.length > 256) {
      throw new BadRequestException('Invalid invitation token.');
    }
    const cleanToken = rawToken.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanToken || !cleanEmail) {
      throw new BadRequestException('Invitation token and email are required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const tokenHash = hashBetaToken(cleanToken);

    return prisma.$transaction(async (tx) => {
      const inv = await tx.betaInvitation.findUnique({ where: { tokenHash } });
      if (!inv) throw new NotFoundException('Invalid beta invitation token.');
      if (inv.revokedAt) throw new ConflictException('Beta invitation has been revoked.');
      if (inv.usedAt) throw new ConflictException('Beta invitation has already been used.');
      if (inv.expiresAt <= new Date()) throw new ConflictException('Beta invitation has expired.');
      if (inv.email.toLowerCase() !== cleanEmail) {
        throw new BadRequestException('Beta invitation email does not match.');
      }

      const usedAt = new Date();
      const updated = await tx.betaInvitation.updateMany({
        where: { id: inv.id, usedAt: null, revokedAt: null, expiresAt: { gt: usedAt } },
        data: { usedAt, usedByUserId: userId ?? null },
      });
      if (updated.count !== 1) throw new ConflictException('Beta invitation is no longer available.');
      return { redeemed: true, id: inv.id, email: inv.email };
    });
  }

  async submitAbuseReport(
    input: { reporterEmail?: string; targetType: string; targetValue: string; reason: string },
    reporterUserId?: string,
  ) {
    if (typeof input.targetType !== 'string' || !input.targetType.trim() ||
        typeof input.targetValue !== 'string' || !input.targetValue.trim() ||
        typeof input.reason !== 'string' || input.reason.trim().length < 10) {
      throw new BadRequestException('targetType, targetValue, and reason (>= 10 chars) are required.');
    }
    if (input.reporterEmail !== undefined && (typeof input.reporterEmail !== 'string' || input.reporterEmail.length > 254)) {
      throw new BadRequestException('Invalid reporter email.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.abuseReport.create({
      data: {
        reporterEmail: input.reporterEmail?.trim() || null,
        reporterUserId: reporterUserId ?? null,
        targetType: input.targetType.trim().slice(0, 60),
        targetValue: input.targetValue.trim().slice(0, 200),
        reason: input.reason.trim().slice(0, 2000),
      },
    });
  }

  // ==================== ADMIN BETA CONTROLS ====================

  private async recordAdminAudit(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    action: string,
    targetType: string,
    targetId: string,
    reason: string,
    metadata: Record<string, unknown> = {},
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action,
        targetType,
        targetId,
        reason,
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: metadata as never,
      },
    });
  }

  async getAdminBetaOverview() {
    const prisma = await this.databaseService.getVerifiedClient();
    const [ctrl, invitations, participantsCount, abuseReports, lastBackup] = await Promise.all([
      this.ensureBetaControl(),
      prisma.betaInvitation.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.user.count(),
      prisma.abuseReport.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.databaseBackup.findFirst({
        where: { status: 'READY' },
        orderBy: { completedAt: 'desc' },
      }),
    ]);

    return {
      controls: {
        ...ctrl,
        featureGates: this.mergeFeatureGates(ctrl.featureGatesJson),
      },
      participantsCount,
      invitations,
      abuseReports,
      lastBackupAt: lastBackup?.completedAt ?? null,
    };
  }

  async updateBetaControls(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      inviteOnlyRegistration?: boolean;
      requireVerifiedEmail?: boolean;
      maxBetaUsers?: number;
      maxWorkspacesPerUser?: number;
      emergencyAdmissionFrozen?: boolean;
      featureGates?: Partial<ProductionFeatureGates>;
      reason: string;
    },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason (>= 5 chars) is required for beta control updates.');
    }
    const current = await this.ensureBetaControl();
    const nextGates = this.mergeFeatureGates({
      ...this.mergeFeatureGates(current.featureGatesJson),
      ...(input.featureGates ?? {}),
    });

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.platformBetaControl.update({
      where: { key: 'global' },
      data: {
        ...(input.inviteOnlyRegistration !== undefined ? { inviteOnlyRegistration: input.inviteOnlyRegistration } : {}),
        ...(input.requireVerifiedEmail !== undefined ? { requireVerifiedEmail: input.requireVerifiedEmail } : {}),
        ...(input.maxBetaUsers !== undefined ? { maxBetaUsers: Math.max(1, Math.trunc(input.maxBetaUsers)) } : {}),
        ...(input.maxWorkspacesPerUser !== undefined
          ? { maxWorkspacesPerUser: Math.max(1, Math.trunc(input.maxWorkspacesPerUser)) }
          : {}),
        ...(input.emergencyAdmissionFrozen !== undefined
          ? { emergencyAdmissionFrozen: input.emergencyAdmissionFrozen }
          : {}),
        featureGatesJson: nextGates as never,
        updatedByUserId: actorUserId,
      },
    });

    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.beta.update_controls',
      'platform_beta_control',
      updated.id,
      input.reason.trim(),
      { inviteOnlyRegistration: updated.inviteOnlyRegistration, emergencyAdmissionFrozen: updated.emergencyAdmissionFrozen },
    );
    return { ...updated, featureGates: nextGates };
  }

  async createBetaInvitation(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: { email: string; expiresInDays?: number; note?: string; reason: string },
  ) {
    if (!input.email?.includes('@') || !input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Valid email and reason (>= 5 chars) are required.');
    }
    const rawToken = `dcloud_beta_${randomBytes(24).toString('base64url')}`;
    const tokenHash = hashBetaToken(rawToken);
    const ttlDays = Math.min(30, Math.max(1, Math.trunc(input.expiresInDays ?? 7)));
    const prisma = await this.databaseService.getVerifiedClient();

    const inv = await prisma.betaInvitation.create({
      data: {
        email: input.email.trim().toLowerCase(),
        tokenHash,
        tokenPrefix: rawToken.slice(0, 18),
        note: input.note?.trim() || null,
        invitedByUserId: actorUserId,
        expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
      },
    });

    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.beta.create_invitation',
      'beta_invitation',
      inv.id,
      input.reason.trim(),
      { email: inv.email },
    );

    return { invitation: inv, rawToken, warning: 'Save this beta invite token now; it is not stored in plaintext.' };
  }

  async revokeBetaInvitation(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    invitationId: string,
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const inv = await prisma.betaInvitation.update({
      where: { id: invitationId },
      data: { revokedAt: new Date() },
    });
    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.beta.revoke_invitation',
      'beta_invitation',
      invitationId,
      reason.trim(),
    );
    return { revoked: true, id: inv.id };
  }
}
