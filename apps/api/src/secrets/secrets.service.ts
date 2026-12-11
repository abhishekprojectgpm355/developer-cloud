import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Aes256GcmSecretsEngineProvider,
  ProvisioningError,
  SECRET_MAX_PER_WORKSPACE,
  SECRET_MAX_VERSIONS_PER_SECRET,
  encryptScopedSecret,
  validateContainerEnvKey,
  validateSecretName,
  validateSecretValue,
} from '@cloud/provisioning';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class SecretsService {
  private readonly engine = new Aes256GcmSecretsEngineProvider();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  private serializeSecret(s: {
    id: string;
    workspaceId: string;
    projectId: string;
    environmentId: string;
    name: string;
    description: string | null;
    backend: string;
    status: string;
    currentVersion: number;
    rotationIntervalDays: number | null;
    lastRotatedAt: Date;
    createdAt: Date;
    updatedAt: Date;
    environment?: { id: string; name: string; slug: string; project?: { id: string; name: string } };
    _count?: { versions: number; bindings: number };
  }) {
    const nextRotationDueAt =
      s.rotationIntervalDays && s.rotationIntervalDays > 0
        ? new Date(s.lastRotatedAt.getTime() + s.rotationIntervalDays * 24 * 60 * 60 * 1000)
        : null;
    const rotationDue = nextRotationDueAt ? nextRotationDueAt <= new Date() : false;
    return {
      id: s.id,
      workspaceId: s.workspaceId,
      projectId: s.projectId,
      environmentId: s.environmentId,
      name: s.name,
      description: s.description,
      backend: s.backend,
      status: s.status,
      currentVersion: s.currentVersion,
      maskedPreview: '••••••••••••',
      rotationIntervalDays: s.rotationIntervalDays,
      lastRotatedAt: s.lastRotatedAt,
      nextRotationDueAt,
      rotationDue,
      versionCount: s._count?.versions ?? s.currentVersion,
      bindingCount: s._count?.bindings ?? 0,
      environment: s.environment ?? null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }

  async listSecrets(
    userId: string,
    workspaceId: string,
    opts?: { projectId?: string; environmentId?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const rows = await prisma.secret.findMany({
      where: {
        workspaceId,
        ...(opts?.projectId ? { projectId: opts.projectId } : {}),
        ...(opts?.environmentId ? { environmentId: opts.environmentId } : {}),
      },
      include: {
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true } } },
        },
        _count: { select: { versions: true, bindings: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
    });
    return {
      backend: this.engine.backendId,
      keyVersion: this.engine.keyVersion,
      items: rows.map((r) => this.serializeSecret(r)),
    };
  }

  async createSecret(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      value?: unknown;
      description?: unknown;
      rotationIntervalDays?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const environmentId = typeof body.environmentId === 'string' ? body.environmentId.trim() : '';
    if (!projectId || !environmentId) {
      throw new BadRequestException('projectId and environmentId are required');
    }
    const env = await this.authz.requireEnvironment(workspaceId, projectId, environmentId);
    if (env.status !== 'ACTIVE') throw new ConflictException('Target environment is not ACTIVE');

    let name: string;
    let plaintext: string;
    try {
      name = validateSecretName(body.name);
      plaintext = validateSecretValue(body.value);
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    let rotationIntervalDays: number | null = null;
    if (body.rotationIntervalDays !== undefined && body.rotationIntervalDays !== null && body.rotationIntervalDays !== '') {
      const d = Number(body.rotationIntervalDays);
      if (!Number.isInteger(d) || d < 1 || d > 365) {
        throw new BadRequestException('rotationIntervalDays must be between 1 and 365');
      }
      rotationIntervalDays = d;
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existingCount = await prisma.secret.count({ where: { workspaceId } });
    if (existingCount >= SECRET_MAX_PER_WORKSPACE) {
      throw new ConflictException(`Workspace secret limit (${SECRET_MAX_PER_WORKSPACE}) reached`);
    }

    const secretId = `sec_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const encrypted = this.engine.encryptSecret(
      { workspaceId, environmentId, secretId, version: 1 },
      plaintext,
    );

    const created = await prisma.$transaction(async (tx) => {
      const dup = await tx.secret.findUnique({
        where: { environmentId_name: { environmentId, name } },
      });
      if (dup) throw new ConflictException(`Secret "${name}" already exists in this environment`);

      const sec = await tx.secret.create({
        data: {
          id: secretId,
          workspaceId,
          projectId,
          environmentId,
          name,
          description:
            typeof body.description === 'string' && body.description.trim()
              ? body.description.trim().slice(0, 240)
              : null,
          backend: encrypted.backend,
          status: 'ACTIVE',
          currentVersion: 1,
          rotationIntervalDays,
          createdByUserId: userId,
        },
        include: {
          environment: {
            select: { id: true, name: true, slug: true, project: { select: { id: true, name: true } } },
          },
          _count: { select: { versions: true, bindings: true } },
        },
      });

      await tx.secretVersion.create({
        data: {
          workspaceId,
          secretId: sec.id,
          version: 1,
          ciphertext: encrypted.ciphertext,
          keyVersion: encrypted.keyVersion,
          checksumSha256: encrypted.checksumSha256,
          createdByUserId: userId,
        },
      });

      await tx.secretAccessLog.create({
        data: {
          workspaceId,
          secretId: sec.id,
          actorType: 'USER',
          actorId: userId,
          action: 'CREATED',
          version: 1,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.created',
        targetType: 'secret',
        targetId: sec.id,
        metadata: { environmentId, name, version: 1, backend: encrypted.backend },
      });

      return sec;
    });

    return this.serializeSecret(created);
  }

  async getSecretDetail(userId: string, workspaceId: string, secretId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({
      where: { id: secretId, workspaceId },
      include: {
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true } } },
        },
        versions: {
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            keyVersion: true,
            checksumSha256: true,
            createdByUserId: true,
            createdAt: true,
          },
        },
        bindings: { orderBy: { createdAt: 'desc' } },
        accessLogs: { orderBy: { createdAt: 'desc' }, take: 25 },
        _count: { select: { versions: true, bindings: true } },
      },
    });
    if (!sec) throw new NotFoundException('Secret not found');

    return {
      ...this.serializeSecret(sec),
      versions: sec.versions,
      bindings: sec.bindings,
      accessLogs: sec.accessLogs,
    };
  }

  async updateSecretValue(
    userId: string,
    workspaceId: string,
    secretId: string,
    body: { value?: unknown; description?: unknown; rotationIntervalDays?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
    if (!sec) throw new NotFoundException('Secret not found');
    if (sec.status !== 'ACTIVE') throw new ConflictException('Revoked secrets cannot be updated');

    let plaintext: string | null = null;
    if (body.value !== undefined) {
      try {
        plaintext = validateSecretValue(body.value);
      } catch (err) {
        if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
        throw err;
      }
    }

    const versionCount = await prisma.secretVersion.count({ where: { secretId: sec.id } });
    if (plaintext !== null && versionCount >= SECRET_MAX_VERSIONS_PER_SECRET) {
      throw new ConflictException(`Maximum ${SECRET_MAX_VERSIONS_PER_SECRET} versions per secret reached`);
    }

    await prisma.$transaction(async (tx) => {
      let nextVersion = sec.currentVersion;
      if (plaintext !== null) {
        nextVersion = sec.currentVersion + 1;
        const encrypted = this.engine.encryptSecret(
          { workspaceId, environmentId: sec.environmentId, secretId: sec.id, version: nextVersion },
          plaintext,
        );
        await tx.secretVersion.create({
          data: {
            workspaceId,
            secretId: sec.id,
            version: nextVersion,
            ciphertext: encrypted.ciphertext,
            keyVersion: encrypted.keyVersion,
            checksumSha256: encrypted.checksumSha256,
            createdByUserId: userId,
          },
        });
        await tx.secretBinding.updateMany({
          where: { secretId: sec.id, pinnedVersion: null },
          data: { redeployRequired: true },
        });
      }

      await tx.secret.update({
        where: { id: sec.id },
        data: {
          ...(plaintext !== null ? { currentVersion: nextVersion, lastRotatedAt: new Date() } : {}),
          ...(body.description !== undefined
            ? {
                description:
                  typeof body.description === 'string' && body.description.trim()
                    ? body.description.trim().slice(0, 240)
                    : null,
              }
            : {}),
          ...(body.rotationIntervalDays !== undefined
            ? {
                rotationIntervalDays:
                  body.rotationIntervalDays === null || body.rotationIntervalDays === ''
                    ? null
                    : Math.min(365, Math.max(1, Math.floor(Number(body.rotationIntervalDays)))),
              }
            : {}),
        },
      });

      await tx.secretAccessLog.create({
        data: {
          workspaceId,
          secretId: sec.id,
          actorType: 'USER',
          actorId: userId,
          action: 'UPDATED',
          version: nextVersion,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.updated',
        targetType: 'secret',
        targetId: sec.id,
        metadata: { version: nextVersion },
      });
    });

    return this.getSecretDetail(userId, workspaceId, sec.id);
  }

  async retrieveSecretValue(
    userId: string,
    workspaceId: string,
    secretId: string,
    version?: number,
  ) {
    const member = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
    if (!sec) throw new NotFoundException('Secret not found');

    if (member.role === 'VIEWER') {
      await prisma.secretAccessLog.create({
        data: {
          workspaceId,
          secretId: sec.id,
          actorType: 'USER',
          actorId: userId,
          action: 'DENIED',
          version: version ?? sec.currentVersion,
        },
      });
      throw new ForbiddenException('VIEWER role is not permitted to retrieve secret values');
    }

    if (sec.status !== 'ACTIVE') {
      throw new ConflictException('Secret is REVOKED and cannot be retrieved');
    }

    const targetVersion = version ?? sec.currentVersion;
    const sv = await prisma.secretVersion.findUnique({
      where: { secretId_version: { secretId: sec.id, version: targetVersion } },
    });
    if (!sv) throw new NotFoundException(`Secret version v${targetVersion} not found`);

    const plaintext = this.engine.decryptSecret(
      { workspaceId, environmentId: sec.environmentId, secretId: sec.id, version: targetVersion },
      sv.ciphertext,
    );

    await prisma.$transaction(async (tx) => {
      await tx.secretAccessLog.create({
        data: {
          workspaceId,
          secretId: sec.id,
          actorType: 'USER',
          actorId: userId,
          action: 'RETRIEVED',
          version: targetVersion,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.retrieved',
        targetType: 'secret',
        targetId: sec.id,
        metadata: { version: targetVersion },
      });
    });

    return {
      secretId: sec.id,
      name: sec.name,
      environmentId: sec.environmentId,
      version: targetVersion,
      keyVersion: sv.keyVersion,
      value: plaintext,
    };
  }

  async restoreSecretVersion(
    userId: string,
    workspaceId: string,
    secretId: string,
    sourceVersion: number,
  ) {
    const retrieved = await this.retrieveSecretValue(userId, workspaceId, secretId, sourceVersion);
    const updated = await this.updateSecretValue(userId, workspaceId, secretId, {
      value: retrieved.value,
    });
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.secretAccessLog.create({
      data: {
        workspaceId,
        secretId,
        actorType: 'USER',
        actorId: userId,
        action: 'RESTORED',
        version: updated.currentVersion,
      },
    });
    return updated;
  }

  async bindSecretToTarget(
    userId: string,
    workspaceId: string,
    secretId: string,
    body: { targetType?: unknown; targetId?: unknown; envVarName?: unknown; pinnedVersion?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
    if (!sec) throw new NotFoundException('Secret not found');
    if (sec.status !== 'ACTIVE') throw new ConflictException('Cannot bind a REVOKED secret');

    const targetType = body.targetType === 'CONTAINER_APP' || body.targetType === 'APPLICATION' ? body.targetType : null;
    if (!targetType) throw new BadRequestException('targetType must be CONTAINER_APP or APPLICATION');
    const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    if (!targetId) throw new BadRequestException('targetId is required');

    let envVarName: string;
    try {
      envVarName = validateContainerEnvKey(String(body.envVarName ?? ''));
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    if (targetType === 'CONTAINER_APP') {
      const app = await prisma.containerApplication.findFirst({
        where: { workspaceId, OR: [{ id: targetId }, { resourceId: targetId }] },
      });
      if (!app) throw new NotFoundException('Target container application not found');
      if (app.environmentId !== sec.environmentId) {
        throw new ForbiddenException(
          'Cross-environment secret binding blocked: secret and container app must belong to the same environment',
        );
      }
    } else {
      const app = await prisma.application.findFirst({
        where: { workspaceId, id: targetId },
      });
      if (!app) throw new NotFoundException('Target application not found');
      if (app.environmentId !== sec.environmentId) {
        throw new ForbiddenException(
          'Cross-environment secret binding blocked: secret and application must belong to the same environment',
        );
      }
    }

    const pinnedVersion =
      body.pinnedVersion !== undefined && body.pinnedVersion !== null && body.pinnedVersion !== ''
        ? Number(body.pinnedVersion)
        : null;

    const binding = await prisma.secretBinding.upsert({
      where: { targetType_targetId_envVarName: { targetType, targetId, envVarName } },
      update: { secretId: sec.id, pinnedVersion, redeployRequired: true },
      create: {
        workspaceId,
        secretId: sec.id,
        targetType,
        targetId,
        envVarName,
        pinnedVersion,
        redeployRequired: true,
      },
    });

    await prisma.secretAccessLog.create({
      data: {
        workspaceId,
        secretId: sec.id,
        actorType: 'USER',
        actorId: userId,
        action: 'BOUND',
        version: pinnedVersion ?? sec.currentVersion,
      },
    });

    // If bound to CONTAINER_APP, sync encrypted ContainerEnvironmentVariable at control-plane boundary
    if (targetType === 'CONTAINER_APP') {
      const cApp = await prisma.containerApplication.findFirst({
        where: { workspaceId, OR: [{ id: targetId }, { resourceId: targetId }] },
      });
      if (cApp) {
        const resolved = await this.retrieveSecretValue(
          userId,
          workspaceId,
          sec.id,
          pinnedVersion ?? sec.currentVersion,
        );
        const packed = encryptScopedSecret(
          resolved.value,
          'CONTAINER_ENV_ENCRYPTION_KEY',
          `${workspaceId}:${cApp.id}:${envVarName}`,
        );
        const parts = packed.split(':');
        await prisma.containerEnvironmentVariable.upsert({
          where: { applicationId_key: { applicationId: cApp.id, key: envVarName } },
          update: {
            isSecret: true,
            valuePlaintext: null,
            valueCiphertext: parts[3]!,
            valueIv: parts[1]!,
            valueTag: parts[2]!,
          },
          create: {
            workspaceId,
            applicationId: cApp.id,
            key: envVarName,
            isSecret: true,
            valuePlaintext: null,
            valueCiphertext: parts[3]!,
            valueIv: parts[1]!,
            valueTag: parts[2]!,
          },
        });
      }
    }

    return binding;
  }

  async unbindSecret(
    userId: string,
    workspaceId: string,
    secretId: string,
    bindingId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const binding = await prisma.secretBinding.findFirst({
      where: { id: bindingId, workspaceId, secretId },
    });
    if (!binding) throw new NotFoundException('Secret binding not found');

    await prisma.$transaction(async (tx) => {
      await tx.secretBinding.delete({ where: { id: binding.id } });
      await tx.secretAccessLog.create({
        data: {
          workspaceId,
          secretId,
          actorType: 'USER',
          actorId: userId,
          action: 'UNBOUND',
          version: binding.appliedVersion ?? binding.pinnedVersion,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.unbound',
        targetType: 'secret_binding',
        targetId: binding.id,
        metadata: { targetType: binding.targetType, targetId: binding.targetId, envVarName: binding.envVarName },
      });
    });

    return { unbound: true, bindingId: binding.id };
  }

  async revokeSecret(userId: string, workspaceId: string, secretId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
    if (!sec) throw new NotFoundException('Secret not found');

    await prisma.$transaction(async (tx) => {
      await tx.secret.update({ where: { id: sec.id }, data: { status: 'REVOKED' } });
      await tx.secretAccessLog.create({
        data: {
          workspaceId,
          secretId: sec.id,
          actorType: 'USER',
          actorId: userId,
          action: 'REVOKED',
          version: sec.currentVersion,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.revoked',
        targetType: 'secret',
        targetId: sec.id,
        metadata: {},
      });
    });

    return this.getSecretDetail(userId, workspaceId, sec.id);
  }

  async deleteSecret(
    userId: string,
    workspaceId: string,
    secretId: string,
    confirmName: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
    if (!sec) throw new NotFoundException('Secret not found');
    if (typeof confirmName !== 'string' || confirmName.trim() !== sec.name) {
      throw new BadRequestException(`confirmName must match "${sec.name}"`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.secret.delete({ where: { id: sec.id } });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'secret.deleted',
        targetType: 'secret',
        targetId: sec.id,
        metadata: { name: sec.name, environmentId: sec.environmentId },
      });
    });
    return { deleted: true, id: sec.id };
  }

  async rotateSecret(
    userId: string,
    workspaceId: string,
    secretId: string,
    body?: { value?: unknown },
  ) {
    const nextValue =
      typeof body?.value === 'string' && body.value.length > 0
        ? body.value
        : randomBytes(32).toString('base64url');
    return this.updateSecretValue(userId, workspaceId, secretId, { value: nextValue });
  }
}
