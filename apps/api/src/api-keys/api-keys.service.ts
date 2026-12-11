import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hashApiKeySecret } from '../auth/auth.guard';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import {
  DEVELOPER_API_SCOPES,
  isValidDeveloperScope,
} from './api-key-scopes';

const MAX_EXPIRATION_DAYS = 90;
const DEFAULT_EXPIRATION_DAYS = 30;
const KEY_PREFIX = 'dcloud_live_';

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  listAvailableScopes() {
    return DEVELOPER_API_SCOPES;
  }

  async listKeys(userId: string, workspaceId: string) {
    const member = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const isAdmin = member.role === 'OWNER' || member.role === 'ADMIN';

    const rows = await prisma.developerApiKey.findMany({
      where: isAdmin ? { workspaceId } : { workspaceId, creatorUserId: userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        workspaceId: true,
        creatorUserId: true,
        projectId: true,
        environmentId: true,
        name: true,
        description: true,
        keyPrefix: true,
        keyId: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
        creator: { select: { id: true, name: true, email: true } },
        project: { select: { id: true, name: true, slug: true } },
        environment: { select: { id: true, name: true, slug: true } },
      },
    });

    const now = new Date();
    return rows.map((row) => ({
      ...row,
      maskedKey: `${row.keyPrefix}${row.keyId}_••••••••`,
      status: row.revokedAt ? 'REVOKED' : row.expiresAt <= now ? 'EXPIRED' : 'ACTIVE',
    }));
  }

  async createKey(
    userId: string,
    workspaceId: string,
    body: {
      name?: unknown;
      description?: unknown;
      projectId?: unknown;
      environmentId?: unknown;
      scopes?: unknown;
      expiresInDays?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId);

    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 80) {
      throw new BadRequestException('name must be between 2 and 80 characters.');
    }
    const name = body.name.trim();
    const description =
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 240)
        : null;

    if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
      throw new BadRequestException('At least one valid scope is required.');
    }
    const scopes: string[] = [];
    for (const rawScope of body.scopes) {
      if (typeof rawScope !== 'string' || !isValidDeveloperScope(rawScope)) {
        throw new BadRequestException(`Invalid scope: ${String(rawScope)}`);
      }
      if (!scopes.includes(rawScope)) scopes.push(rawScope);
    }

    const days =
      body.expiresInDays !== undefined ? Number(body.expiresInDays) : DEFAULT_EXPIRATION_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRATION_DAYS) {
      throw new BadRequestException(
        `expiresInDays must be an integer between 1 and ${MAX_EXPIRATION_DAYS}.`,
      );
    }
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : null;
    const environmentId =
      typeof body.environmentId === 'string' && body.environmentId.trim()
        ? body.environmentId.trim()
        : null;
    if (environmentId && !projectId) {
      throw new BadRequestException('projectId is required when environmentId is specified.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    if (projectId) {
      const proj = await prisma.project.findFirst({
        where: { id: projectId, workspaceId },
      });
      if (!proj) throw new NotFoundException('Project not found in workspace.');
    }
    if (environmentId && projectId) {
      const env = await prisma.environment.findFirst({
        where: { id: environmentId, projectId, workspaceId },
      });
      if (!env) throw new NotFoundException('Environment not found in project.');
    }

    const activeCount = await prisma.developerApiKey.count({
      where: { workspaceId, creatorUserId: userId, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (activeCount >= 20) {
      throw new BadRequestException('Maximum 20 active API keys per user per workspace.');
    }

    const keyId = randomBytes(6).toString('hex'); // 12 hex chars
    const secret = randomBytes(32).toString('base64url'); // >= 256 bits random secret
    const rawKey = `${KEY_PREFIX}${keyId}_${secret}`;
    const secretHash = hashApiKeySecret(secret);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.developerApiKey.create({
        data: {
          workspaceId,
          creatorUserId: userId,
          projectId,
          environmentId,
          name,
          description,
          keyPrefix: KEY_PREFIX,
          keyId,
          secretHash,
          scopes,
          expiresAt,
        },
        select: {
          id: true,
          workspaceId: true,
          creatorUserId: true,
          projectId: true,
          environmentId: true,
          name: true,
          description: true,
          keyPrefix: true,
          keyId: true,
          scopes: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'api_key.created',
        targetType: 'developer_api_key',
        targetId: row.id,
        metadata: {
          keyId: row.keyId,
          name: row.name,
          scopeCount: scopes.length,
        },
      });

      return row;
    });

    return {
      apiKey: {
        ...created,
        maskedKey: `${created.keyPrefix}${created.keyId}_••••••••`,
        status: 'ACTIVE',
      },
      rawKey,
      warning: 'Store this API key securely now. It will never be displayed again.',
    };
  }

  async revokeKey(userId: string, workspaceId: string, idOrKeyId: string) {
    const member = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const record = await prisma.developerApiKey.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrKeyId }, { keyId: idOrKeyId }],
      },
    });
    if (!record) {
      throw new NotFoundException('API key not found.');
    }
    const isAdmin = member.role === 'OWNER' || member.role === 'ADMIN';
    if (record.creatorUserId !== userId && !isAdmin) {
      throw new ForbiddenException('You can only revoke your own API keys.');
    }

    if (!record.revokedAt) {
      await prisma.$transaction(async (tx) => {
        await tx.developerApiKey.update({
          where: { id: record.id },
          data: { revokedAt: new Date(), revokedByUserId: userId },
        });
        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'api_key.revoked',
          targetType: 'developer_api_key',
          targetId: record.id,
          metadata: { keyId: record.keyId, name: record.name },
        });
      });
    }

    return { revoked: true, id: record.id };
  }

  async updateKey(
    userId: string,
    workspaceId: string,
    idOrKeyId: string,
    body: {
      name?: unknown;
      description?: unknown;
      scopes?: unknown;
    },
  ) {
    const member = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const record = await prisma.developerApiKey.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrKeyId }, { keyId: idOrKeyId }],
      },
    });
    if (!record) throw new NotFoundException('API key not found.');
    if (record.revokedAt) throw new BadRequestException('Cannot update a revoked API key.');
    const isAdmin = member.role === 'OWNER' || member.role === 'ADMIN';
    if (record.creatorUserId !== userId && !isAdmin) {
      throw new ForbiddenException('You can only update your own API keys.');
    }

    const nextName =
      typeof body.name === 'string' && body.name.trim().length >= 2 && body.name.trim().length <= 80
        ? body.name.trim()
        : record.name;
    const nextDesc =
      body.description === null
        ? null
        : typeof body.description === 'string'
          ? body.description.trim().slice(0, 240) || null
          : record.description;

    let nextScopes = record.scopes;
    if (Array.isArray(body.scopes)) {
      if (body.scopes.length === 0) {
        throw new BadRequestException('At least one valid scope is required.');
      }
      const validated: string[] = [];
      for (const s of body.scopes) {
        if (typeof s !== 'string' || !isValidDeveloperScope(s)) {
          throw new BadRequestException(`Invalid scope: ${String(s)}`);
        }
        if (!validated.includes(s)) validated.push(s);
      }
      nextScopes = validated;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.developerApiKey.update({
        where: { id: record.id },
        data: { name: nextName, description: nextDesc, scopes: nextScopes },
        select: {
          id: true,
          workspaceId: true,
          creatorUserId: true,
          projectId: true,
          environmentId: true,
          name: true,
          description: true,
          keyPrefix: true,
          keyId: true,
          scopes: true,
          expiresAt: true,
          lastUsedAt: true,
          revokedAt: true,
          createdAt: true,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'api_key.updated',
        targetType: 'developer_api_key',
        targetId: row.id,
        metadata: { keyId: row.keyId, scopeCount: nextScopes.length },
      });
      return row;
    });

    const now = new Date();
    return {
      ...updated,
      maskedKey: `${updated.keyPrefix}${updated.keyId}_••••••••`,
      status: updated.revokedAt ? 'REVOKED' : updated.expiresAt <= now ? 'EXPIRED' : 'ACTIVE',
    };
  }

  async rotateKey(userId: string, workspaceId: string, idOrKeyId: string) {
    const member = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const record = await prisma.developerApiKey.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrKeyId }, { keyId: idOrKeyId }],
      },
    });
    if (!record) throw new NotFoundException('API key not found.');
    if (record.revokedAt) throw new BadRequestException('Cannot rotate a revoked API key.');
    const isAdmin = member.role === 'OWNER' || member.role === 'ADMIN';
    if (record.creatorUserId !== userId && !isAdmin) {
      throw new ForbiddenException('You can only rotate your own API keys.');
    }

    const keyId = randomBytes(6).toString('hex');
    const secret = randomBytes(32).toString('base64url');
    const rawKey = `${KEY_PREFIX}${keyId}_${secret}`;
    const secretHash = hashApiKeySecret(secret);
    const expiresAt = new Date(Date.now() + DEFAULT_EXPIRATION_DAYS * 24 * 60 * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      await tx.developerApiKey.update({
        where: { id: record.id },
        data: { revokedAt: new Date(), revokedByUserId: userId },
      });
      const row = await tx.developerApiKey.create({
        data: {
          workspaceId,
          creatorUserId: record.creatorUserId,
          projectId: record.projectId,
          environmentId: record.environmentId,
          name: record.name,
          description: record.description,
          keyPrefix: KEY_PREFIX,
          keyId,
          secretHash,
          scopes: record.scopes,
          expiresAt,
        },
        select: {
          id: true,
          workspaceId: true,
          creatorUserId: true,
          projectId: true,
          environmentId: true,
          name: true,
          description: true,
          keyPrefix: true,
          keyId: true,
          scopes: true,
          expiresAt: true,
          createdAt: true,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'api_key.rotated',
        targetType: 'developer_api_key',
        targetId: row.id,
        metadata: { rotatedFromId: record.id, oldKeyId: record.keyId, newKeyId: row.keyId },
      });
      return row;
    });

    return {
      apiKey: {
        ...created,
        maskedKey: `${created.keyPrefix}${created.keyId}_••••••••`,
        status: 'ACTIVE',
      },
      rotatedFromId: record.id,
      rawKey,
      warning: 'Store this rotated API key securely now. The previous key has been revoked.',
    };
  }

  async listServiceAccounts(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const members = await prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        user: { email: { endsWith: '@service-account.devcloud.internal' } },
      },
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userIds = members.map((m) => m.userId);
    const keys =
      userIds.length > 0
        ? await prisma.developerApiKey.findMany({
            where: { workspaceId, creatorUserId: { in: userIds } },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              creatorUserId: true,
              projectId: true,
              environmentId: true,
              name: true,
              keyPrefix: true,
              keyId: true,
              scopes: true,
              expiresAt: true,
              lastUsedAt: true,
              revokedAt: true,
              createdAt: true,
            },
          })
        : [];

    const now = new Date();
    return members.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      principalType: 'SERVICE_ACCOUNT',
      createdAt: m.createdAt,
      keys: keys
        .filter((k) => k.creatorUserId === m.userId)
        .map((k) => ({
          ...k,
          maskedKey: `${k.keyPrefix}${k.keyId}_••••••••`,
          status: k.revokedAt ? 'REVOKED' : k.expiresAt <= now ? 'EXPIRED' : 'ACTIVE',
        })),
    }));
  }

  async createServiceAccount(
    userId: string,
    workspaceId: string,
    body: {
      name?: unknown;
      role?: unknown;
      projectId?: unknown;
      environmentId?: unknown;
      scopes?: unknown;
      expiresInDays?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 64) {
      throw new BadRequestException('Service account name must be 2-64 characters.');
    }
    const name = body.name.trim();
    const role = body.role === 'VIEWER' ? 'VIEWER' : 'DEVELOPER';
    if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
      throw new BadRequestException('At least one valid scope is required for the service account key.');
    }
    const scopes: string[] = [];
    for (const raw of body.scopes) {
      if (typeof raw !== 'string' || !isValidDeveloperScope(raw)) {
        throw new BadRequestException(`Invalid scope: ${String(raw)}`);
      }
      if (!scopes.includes(raw)) scopes.push(raw);
    }

    const days = body.expiresInDays !== undefined ? Number(body.expiresInDays) : DEFAULT_EXPIRATION_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRATION_DAYS) {
      throw new BadRequestException(`expiresInDays must be between 1 and ${MAX_EXPIRATION_DAYS}.`);
    }

    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : null;
    const environmentId =
      typeof body.environmentId === 'string' && body.environmentId.trim() ? body.environmentId.trim() : null;
    if (environmentId && !projectId) {
      throw new BadRequestException('projectId is required when environmentId is specified.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    if (projectId) {
      const proj = await prisma.project.findFirst({ where: { id: projectId, workspaceId } });
      if (!proj) throw new NotFoundException('Project not found in workspace.');
    }
    if (environmentId && projectId) {
      const env = await prisma.environment.findFirst({ where: { id: environmentId, projectId, workspaceId } });
      if (!env) throw new NotFoundException('Environment not found in project.');
    }

    const slugPart = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'svc';
    const saEmail = `sa-${slugPart}-${randomBytes(4).toString('hex')}@service-account.devcloud.internal`;
    const keyId = randomBytes(6).toString('hex');
    const secret = randomBytes(32).toString('base64url');
    const rawKey = `${KEY_PREFIX}${keyId}_${secret}`;
    const secretHash = hashApiKeySecret(secret);
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const result = await prisma.$transaction(async (tx) => {
      const saUser = await tx.user.create({
        data: {
          id: `sa_${randomBytes(12).toString('hex')}`,
          name,
          email: saEmail,
          emailVerified: true,
        },
        select: { id: true, name: true, email: true, createdAt: true },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId,
          userId: saUser.id,
          role,
        },
      });

      const apiKey = await tx.developerApiKey.create({
        data: {
          workspaceId,
          creatorUserId: saUser.id,
          projectId,
          environmentId,
          name: `${name} primary key`,
          description: `Service account identity (${role})`,
          keyPrefix: KEY_PREFIX,
          keyId,
          secretHash,
          scopes,
          expiresAt,
        },
        select: {
          id: true,
          workspaceId: true,
          creatorUserId: true,
          projectId: true,
          environmentId: true,
          name: true,
          keyPrefix: true,
          keyId: true,
          scopes: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'service_account.created',
        targetType: 'service_account',
        targetId: saUser.id,
        metadata: { email: saEmail, role, keyId, scopeCount: scopes.length },
      });

      return { saUser, apiKey };
    });

    return {
      serviceAccount: {
        id: result.saUser.id,
        name: result.saUser.name,
        email: result.saUser.email,
        role,
        principalType: 'SERVICE_ACCOUNT',
        createdAt: result.saUser.createdAt,
      },
      apiKey: {
        ...result.apiKey,
        maskedKey: `${result.apiKey.keyPrefix}${result.apiKey.keyId}_••••••••`,
        status: 'ACTIVE',
      },
      rawKey,
      warning: 'Store this service account credential securely now. It will never be displayed again.',
    };
  }

  async revokeServiceAccount(userId: string, workspaceId: string, serviceAccountId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const member = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId: serviceAccountId,
        user: { email: { endsWith: '@service-account.devcloud.internal' } },
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!member) {
      throw new NotFoundException('Service account not found in workspace.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.developerApiKey.updateMany({
        where: { workspaceId, creatorUserId: serviceAccountId, revokedAt: null },
        data: { revokedAt: new Date(), revokedByUserId: userId },
      });
      await tx.workspaceMember.delete({
        where: { id: member.id },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'service_account.revoked',
        targetType: 'service_account',
        targetId: serviceAccountId,
        metadata: { email: member.user.email, name: member.user.name },
      });
    });

    return { revoked: true, id: serviceAccountId };
  }
}
