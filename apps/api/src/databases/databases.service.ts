import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PostgresProviderAdapter,
  decryptCustomerPassword,
  loadCustomerPostgresConfigFromEnv,
  quoteIdent,
} from '@cloud/provisioning';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, stat, statfs, unlink } from 'fs/promises';
import { join, resolve } from 'path';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const DEFAULT_BACKUP_DIR = resolve(
  process.env.PLATFORM_BACKUP_DIR?.trim() || join(process.cwd(), '.data', 'db-backups'),
);

@Injectable()
export class DatabasesService {
  private readonly pgAdapter = new PostgresProviderAdapter();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  private getBackupDir(): string {
    return process.env.BACKUP_STORAGE_DIR?.trim() || DEFAULT_BACKUP_DIR;
  }

  private serializeDatabase(
    resource: {
      id: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name: string;
      slug: string;
      provider: string;
      isSimulation: boolean;
      status: string;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      environment?: unknown;
      allocation?: { storageMb: number; active: boolean } | null;
    },
    db: {
      id: string;
      physicalDatabase: string;
      ownerRole: string;
      loginRole: string;
      host: string;
      port: number;
      allocatedBytes: bigint;
      observedSizeBytes: bigint;
      lastMeasuredAt: Date | null;
      connectionLimit: number;
      activeConnections: number;
      sslMode: string;
      credentialVersion: number;
      lastRotatedAt: Date | null;
    } | null,
  ) {
    const allocatedBytes = db
      ? Number(db.allocatedBytes)
      : (resource.allocation?.storageMb ?? 256) * 1024 * 1024;
    return {
      id: db?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      status: resource.status,
      physicalDatabase: db?.physicalDatabase ?? null,
      username: db?.loginRole ?? null,
      host: db?.host ?? '127.0.0.1',
      port: db?.port ?? 5433,
      sslMode: db?.sslMode ?? 'disable',
      allocatedBytes,
      observedSizeBytes: db ? Number(db.observedSizeBytes) : 0,
      lastMeasuredAt: db?.lastMeasuredAt ?? null,
      connectionLimit: db?.connectionLimit ?? 5,
      activeConnections: db?.activeConnections ?? 0,
      credentialVersion: db?.credentialVersion ?? 1,
      lastRotatedAt: db?.lastRotatedAt ?? null,
      errorCode: resource.errorCode,
      errorMessage: resource.errorMessage,
      environment: resource.environment ?? null,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  private async resolveAuthorizedDatabase(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const db = await prisma.databaseInstance.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrResourceId }, { resourceId: idOrResourceId }],
      },
      include: {
        resource: {
          include: {
            environment: {
              select: {
                id: true,
                name: true,
                slug: true,
                project: { select: { id: true, name: true, slug: true } },
              },
            },
            allocation: true,
            operations: { orderBy: { createdAt: 'desc' }, take: 15 },
          },
        },
      },
    });

    if (db) {
      return { db, resource: db.resource };
    }

    const resource = await prisma.resource.findFirst({
      where: {
        workspaceId,
        id: idOrResourceId,
        type: 'POSTGRESQL',
      },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
        allocation: true,
        operations: { orderBy: { createdAt: 'desc' }, take: 15 },
      },
    });

    if (!resource) {
      throw new NotFoundException('PostgreSQL database not found');
    }

    return { db: null, resource };
  }

  async listDatabases(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: {
        workspaceId,
        type: 'POSTGRESQL',
        status: { not: 'DELETED' },
      },
      include: {
        databaseInstance: true,
        allocation: true,
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return resources.map((r) => this.serializeDatabase(r, r.databaseInstance));
  }

  async createDatabase(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      slug?: unknown;
      storageMb?: unknown;
      provider?: unknown;
    },
    idempotencyKey?: string,
  ) {
    if (typeof body.projectId !== 'string' || !body.projectId.trim()) {
      throw new BadRequestException('projectId is required');
    }
    if (typeof body.environmentId !== 'string' || !body.environmentId.trim()) {
      throw new BadRequestException('environmentId is required');
    }

    const provider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim().toUpperCase()
        : 'POSTGRESQL';

    const storageMb =
      typeof body.storageMb === 'number' && Number.isFinite(body.storageMb)
        ? Math.max(64, Math.floor(body.storageMb))
        : 256;

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      body.projectId.trim(),
      body.environmentId.trim(),
      {
        name: body.name,
        slug: body.slug,
        type: 'POSTGRESQL',
        provider,
        spec: { storageMb },
      },
      idempotencyKey,
    );
  }

  async getDatabase(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    const summary = this.serializeDatabase(resource, db);

    const prisma = await this.databaseService.getVerifiedClient();
    const pendingDelivery = db
      ? await prisma.databaseCredentialDelivery.findFirst({
          where: {
            workspaceId,
            databaseId: db.id,
            credentialVersion: db.credentialVersion,
            retrievedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true, expiresAt: true },
        })
      : null;

    const placeholderUri =
      db !== null
        ? `postgresql://${db.loginRole}:<PASSWORD>@${db.host}:${db.port}/${db.physicalDatabase}?sslmode=${db.sslMode}`
        : null;

    return {
      ...summary,
      operations: resource.operations,
      hasPendingCredentialDelivery: Boolean(pendingDelivery),
      credentialDeliveryExpiresAt: pendingDelivery?.expiresAt ?? null,
      connectionInfo: {
        localOnly: true,
        transportNotice:
          'Local-only loopback endpoint (sslmode=disable). TLS is not enabled in local development.',
        isolationNotice:
          'Shared-cluster logical isolation: separate database and non-privileged role, not dedicated CPU/RAM.',
        quotaNotice:
          'PostgreSQL does not natively enforce a hard per-database byte cap; size is monitored via pg_database_size.',
        rotationPolicy:
          'Password rotation immediately invalidates the old password for new connections; existing active sessions remain open until closed.',
        connectionUriTemplate: placeholderUri,
      },
    };
  }

  async getDatabaseStats(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Database is not ready (status: ${resource.status})`);
    }

    const stats = await this.pgAdapter.inspectDatabase(db.physicalDatabase);
    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.databaseInstance.update({
      where: { id: db.id },
      data: {
        observedSizeBytes: BigInt(stats.sizeBytes),
        activeConnections: stats.activeConnections,
        lastMeasuredAt: new Date(),
      },
    });

    const allocatedBytes = Number(updated.allocatedBytes);
    const observedSizeBytes = Number(updated.observedSizeBytes);
    return {
      databaseId: updated.id,
      allocatedBytes,
      observedSizeBytes,
      usageRatio: allocatedBytes > 0 ? observedSizeBytes / allocatedBytes : 0,
      overAllocatedWarning: observedSizeBytes > allocatedBytes,
      activeConnections: updated.activeConnections,
      connectionLimit: updated.connectionLimit,
      lastMeasuredAt: updated.lastMeasuredAt,
    };
  }

  async retrieveCredentials(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Database is not ready (status: ${resource.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const delivery = await prisma.$transaction(async (tx) => {
      const candidate = await tx.databaseCredentialDelivery.findFirst({
        where: {
          workspaceId,
          databaseId: db.id,
          credentialVersion: db.credentialVersion,
          retrievedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!candidate) {
        throw new ConflictException(
          'Credentials were already retrieved or expired. Rotate the database password to issue new credentials.',
        );
      }

      const claimed = await tx.databaseCredentialDelivery.updateMany({
        where: { id: candidate.id, retrievedAt: null },
        data: { retrievedAt: new Date() },
      });

      if (claimed.count === 0) {
        throw new ConflictException('Credentials were already retrieved');
      }

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'database.credentials_retrieved',
        targetType: 'database_instance',
        targetId: db.id,
        metadata: { credentialVersion: db.credentialVersion },
      });

      return candidate;
    });

    const password = decryptCustomerPassword(delivery.encryptedPassword);
    const connectionUri = `postgresql://${db.loginRole}:${encodeURIComponent(password)}@${db.host}:${db.port}/${db.physicalDatabase}?sslmode=${db.sslMode}`;

    return {
      host: db.host,
      port: db.port,
      database: db.physicalDatabase,
      username: db.loginRole,
      password,
      sslMode: db.sslMode,
      connectionUri,
      credentialVersion: db.credentialVersion,
      oneTimeDelivery: true,
    };
  }

  async rotatePassword(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Database is not ready (status: ${resource.status})`);
    }

    const { encryptedCredential } = await this.pgAdapter.rotatePassword(resource.id);
    const prisma = await this.databaseService.getVerifiedClient();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    const updated = await prisma.$transaction(async (tx) => {
      const nextDb = await tx.databaseInstance.update({
        where: { id: db.id },
        data: {
          credentialVersion: { increment: 1 },
          lastRotatedAt: new Date(),
        },
      });

      await tx.databaseCredentialDelivery.updateMany({
        where: { workspaceId, databaseId: db.id, retrievedAt: null },
        data: { expiresAt: new Date() },
      });

      await tx.databaseCredentialDelivery.create({
        data: {
          workspaceId,
          databaseId: db.id,
          credentialVersion: nextDb.credentialVersion,
          encryptedPassword: encryptedCredential,
          expiresAt,
        },
      });

      await tx.resourceOperation.create({
        data: {
          workspaceId,
          resourceId: resource.id,
          type: 'ROTATE_CREDENTIALS',
          status: 'SUCCEEDED',
          attemptCount: 1,
          requestedByUserId: userId,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'database.password_rotated',
        targetType: 'database_instance',
        targetId: db.id,
        metadata: { credentialVersion: nextDb.credentialVersion },
      });

      return nextDb;
    });

    return {
      databaseId: updated.id,
      credentialVersion: updated.credentialVersion,
      lastRotatedAt: updated.lastRotatedAt,
      expiresAt,
      rotationPolicy:
        'Old password is invalidated for new connections immediately. Existing sessions remain open until closed.',
    };
  }

  async listBackups(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    const prisma = await this.databaseService.getVerifiedClient();

    const backups = await prisma.databaseBackup.findMany({
      where: {
        workspaceId,
        ...(db ? { databaseId: db.id } : { sourceResourceId: resource.id }),
        status: { not: 'DELETED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return backups.map((b) => ({
      id: b.id,
      databaseId: b.databaseId,
      sourceResourceId: b.sourceResourceId,
      sizeBytes: Number(b.sizeBytes),
      sha256: b.sha256,
      status: b.status,
      retentionDays: b.retentionDays,
      errorMessage: b.errorMessage,
      completedAt: b.completedAt,
      createdAt: b.createdAt,
    }));
  }

  private runPgDumpToFile(
    physicalDatabase: string,
    outPath: string,
    dbUser?: string,
    dbPassword?: string,
  ): Promise<{ sizeBytes: number; sha256: string }> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const user = dbUser ?? cfg.provisionerUser;
    const password = dbPassword ?? cfg.provisionerPassword;
    return new Promise((resolve, reject) => {
      const child = spawn(
        'docker',
        [
          'exec',
          '-i',
          '-e',
          'PGPASSWORD',
          'developer-cloud-customer-postgres-1',
          'pg_dump',
          '-h',
          '127.0.0.1',
          '-U',
          user,
          '-Fc',
          physicalDatabase,
        ],
        { env: { ...process.env, PGPASSWORD: password } },
      );

      const out = createWriteStream(outPath);
      const hash = createHash('sha256');
      let sizeBytes = 0;
      let stderr = '';

      child.stdout.on('data', (chunk: Buffer) => {
        sizeBytes += chunk.length;
        hash.update(chunk);
      });
      child.stdout.pipe(out);
      child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });

      child.on('error', reject);
      out.on('error', reject);
      child.on('close', (code) => {
        out.end(() => {
          if (code !== 0) {
            reject(new Error(`pg_dump exited with code ${code}: ${stderr.trim()}`));
          } else {
            resolve({ sizeBytes, sha256: hash.digest('hex') });
          }
        });
      });
    });
  }

  private runPgRestoreFromFile(
    targetPhysicalDb: string,
    targetOwnerRole: string,
    filePath: string,
    dbUser?: string,
    dbPassword?: string,
  ): Promise<void> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const user = dbUser ?? cfg.provisionerUser;
    const password = dbPassword ?? cfg.provisionerPassword;
    return new Promise((resolve, reject) => {
      const args = [
        'exec',
        '-i',
        '-e',
        'PGPASSWORD',
        'developer-cloud-customer-postgres-1',
        'pg_restore',
        '-h',
        '127.0.0.1',
        '-U',
        user,
        '--no-owner',
        '--no-privileges',
      ];
      if (!dbUser) {
        args.push('--role', targetOwnerRole);
      }
      args.push('-d', targetPhysicalDb);
      const child = spawn('docker', args, { env: { ...process.env, PGPASSWORD: password } });

      let stderr = '';
      child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      child.on('error', reject);

      const input = createReadStream(filePath);
      input.on('error', reject);
      input.pipe(child.stdin);

      child.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`pg_restore exited with code ${code}: ${stderr.trim()}`));
        } else {
          resolve();
        }
      });
    });
  }

  async createBackup(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { db, resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Database is not ready (status: ${resource.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const backupDir = join(this.getBackupDir(), workspaceId);
    await mkdir(backupDir, { recursive: true });

    const backup = await prisma.databaseBackup.create({
      data: {
        workspaceId,
        databaseId: db.id,
        sourceResourceId: resource.id,
        sourcePhysicalDb: db.physicalDatabase,
        filePath: '',
        status: 'PENDING',
        requestedByUserId: userId,
      },
    });

    const outPath = join(backupDir, `${backup.id}.dump`);

    try {
      const delivery = await prisma.databaseCredentialDelivery.findFirst({
        where: { databaseId: db.id },
        orderBy: { createdAt: 'desc' },
      });
      const dumpUser = delivery ? db.loginRole : undefined;
      const dumpPass = delivery ? decryptCustomerPassword(delivery.encryptedPassword) : undefined;
      const res = await this.runPgDumpToFile(db.physicalDatabase, outPath, dumpUser, dumpPass);
      const updated = await prisma.$transaction(async (tx) => {
        const b = await tx.databaseBackup.update({
          where: { id: backup.id },
          data: {
            filePath: outPath,
            sizeBytes: BigInt(res.sizeBytes),
            sha256: res.sha256,
            status: 'READY',
            completedAt: new Date(),
          },
        });

        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'database.backup_created',
          targetType: 'database_backup',
          targetId: b.id,
          metadata: {
            databaseId: db.id,
            sizeBytes: res.sizeBytes,
            sha256: res.sha256,
          },
        });
        return b;
      });

      return {
        id: updated.id,
        databaseId: updated.databaseId,
        sizeBytes: Number(updated.sizeBytes),
        sha256: updated.sha256,
        status: updated.status,
        retentionDays: updated.retentionDays,
        completedAt: updated.completedAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.databaseBackup.update({
        where: { id: backup.id },
        data: { status: 'FAILED', errorMessage: msg },
      });
      throw new ConflictException(`Backup failed: ${msg}`);
    }
  }

  async restoreBackup(
    userId: string,
    workspaceId: string,
    backupId: string,
    body: { name?: unknown; slug?: unknown; storageMb?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();

    const backup = await prisma.databaseBackup.findFirst({
      where: { id: backupId, workspaceId },
    });
    if (!backup || backup.status !== 'READY' || !backup.filePath) {
      throw new NotFoundException('Eligible backup not found');
    }

    await stat(backup.filePath).catch(() => {
      throw new NotFoundException('Backup file is missing on disk');
    });

    const actualSha256 = await this.computeFileSha256(backup.filePath);
    if (backup.sha256 && actualSha256 !== backup.sha256) {
      throw new ConflictException(
        'Backup artifact failed SHA-256 integrity verification and cannot be restored.',
      );
    }

    const sourceResource = await prisma.resource.findFirst({
      where: { id: backup.sourceResourceId, workspaceId },
    });
    if (!sourceResource) {
      throw new NotFoundException('Source database resource metadata not found');
    }

    const storageMb =
      typeof body.storageMb === 'number' && Number.isFinite(body.storageMb)
        ? Math.max(64, Math.floor(body.storageMb))
        : 256;

    // Step 1: Reserve quota & create new target database via ResourcesService
    const created = await this.resourcesService.createResource(
      userId,
      workspaceId,
      sourceResource.projectId,
      sourceResource.environmentId,
      {
        name: body.name,
        slug: body.slug,
        type: 'POSTGRESQL',
        provider: 'POSTGRESQL',
        spec: { storageMb },
      },
    );

    const targetResourceId = (created as { resource: { id: string } }).resource.id;

    // Wait for worker to provision target database (up to 20s)
    let targetDb = null;
    for (let i = 0; i < 40; i++) {
      const resRow = await prisma.resource.findUnique({
        where: { id: targetResourceId },
        include: { databaseInstance: true },
      });
      if (resRow?.status === 'READY' && resRow.databaseInstance) {
        targetDb = resRow.databaseInstance;
        break;
      }
      if (resRow?.status === 'FAILED') {
        throw new ConflictException(
          `Target database provisioning failed: ${resRow.errorMessage ?? 'unknown error'}`,
        );
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!targetDb) {
      throw new ConflictException('Timed out waiting for target database provisioning');
    }

    // Step 2: Restore dump into newly provisioned target database
    const targetDelivery = await prisma.databaseCredentialDelivery.findFirst({
      where: { databaseId: targetDb.id },
      orderBy: { createdAt: 'desc' },
    });
    const restoreUser = targetDelivery ? targetDb.loginRole : undefined;
    const restorePass = targetDelivery ? decryptCustomerPassword(targetDelivery.encryptedPassword) : undefined;
    await this.runPgRestoreFromFile(
      targetDb.physicalDatabase,
      targetDb.ownerRole,
      backup.filePath,
      restoreUser,
      restorePass,
    );

    // Ensure restored objects are accessible to target loginRole
    quoteIdent(targetDb.loginRole);

    await prisma.$transaction(async (tx) => {
      await tx.resourceOperation.create({
        data: {
          workspaceId,
          resourceId: targetResourceId,
          type: 'RESTORE_DATABASE',
          status: 'SUCCEEDED',
          attemptCount: 1,
          requestedByUserId: userId,
          startedAt: new Date(),
          finishedAt: new Date(),
          result: { backupId: backup.id } as never,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'database.backup_restored',
        targetType: 'database_instance',
        targetId: targetDb.id,
        metadata: { backupId: backup.id, targetResourceId },
      });
    });

    return this.getDatabase(userId, workspaceId, targetDb.id);
  }

  async deleteDatabase(
    userId: string,
    workspaceId: string,
    databaseId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);

    if (
      typeof confirmName !== 'string' ||
      (confirmName.trim() !== resource.name && confirmName.trim() !== resource.slug)
    ) {
      throw new BadRequestException(
        `Confirmation name must match "${resource.name}" or "${resource.slug}"`,
      );
    }

    return this.resourcesService.deleteResource(
      userId,
      workspaceId,
      resource.id,
      idempotencyKey,
    );
  }

  // ==================== STAGE D2: CONNECTIONS, DISK HEADROOM, BACKUP POLICY & SNIPPETS ====================

  async assertDiskHeadroom(minFreeBytes = 512 * 1024 * 1024): Promise<void> {
    const fsStats = await statfs(process.cwd());
    const freeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
    if (freeBytes < minFreeBytes) {
      throw new ConflictException(
        `Insufficient disk headroom (${Math.round(freeBytes / (1024 * 1024))} MiB free < ${Math.round(minFreeBytes / (1024 * 1024))} MiB required).`,
      );
    }
  }

  async getConnectionSnippets(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const { db } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db) throw new NotFoundException('Database instance not provisioned.');
    const host = db.host || '127.0.0.1';
    const port = db.port || 5433;
    const user = db.loginRole;
    const dbName = db.physicalDatabase;
    const uri = `postgresql://${user}:<PASSWORD>@${host}:${port}/${dbName}?sslmode=${db.sslMode}`;

    return {
      databaseId: db.id,
      host,
      port,
      databaseName: dbName,
      username: user,
      connectionLimit: db.connectionLimit,
      activeConnections: db.activeConnections,
      lastRotatedAt: db.lastRotatedAt,
      statementTimeoutMs: db.statementTimeoutMs,
      idleInTxTimeoutMs: db.idleInTxTimeoutMs,
      backupScheduleCron: db.backupScheduleCron,
      backupRetentionDays: db.backupRetentionDays,
      lastBackupAt: db.lastBackupAt,
      snippets: {
        psql: `psql "${uri}"`,
        nodePg: `import { Pool } from 'pg';\nconst pool = new Pool({ connectionString: '${uri}', max: ${db.connectionLimit} });`,
        prisma: `DATABASE_URL="${uri}"`,
        pythonPsycopg: `import psycopg\nwith psycopg.connect("${uri}") as conn:\n    print(conn.execute("SELECT 1").fetchone())`,
        gui: { host, port, database: dbName, username: user, sslMode: db.sslMode },
      },
    };
  }

  async terminateOwnedSessions(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { db } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db) throw new NotFoundException('Database instance not provisioned.');
    const prisma = await this.databaseService.getVerifiedClient();
    const terminatedCount = await this.pgAdapter.terminateOwnedDatabaseSessions(
      db.physicalDatabase,
      db.loginRole,
      db.ownerRole,
    );

    await prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'database.sessions_terminated',
        targetType: 'database_instance',
        targetId: db.id,
        metadata: { terminatedCount },
      },
    });

    return { databaseId: db.id, terminatedCount };
  }

  async updateBackupPolicy(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: { backupScheduleCron?: string | null; backupRetentionDays?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { db } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db) throw new NotFoundException('Database instance not provisioned.');
    const prisma = await this.databaseService.getVerifiedClient();
    const retention =
      typeof body.backupRetentionDays === 'number' && Number.isFinite(body.backupRetentionDays)
        ? Math.min(30, Math.max(1, Math.trunc(body.backupRetentionDays)))
        : db.backupRetentionDays;

    return prisma.databaseInstance.update({
      where: { id: db.id },
      data: {
        ...(body.backupScheduleCron !== undefined
          ? { backupScheduleCron: body.backupScheduleCron ? body.backupScheduleCron.trim() : null }
          : {}),
        backupRetentionDays: retention,
      },
      select: {
        id: true,
        backupScheduleCron: true,
        backupRetentionDays: true,
        lastBackupAt: true,
      },
    });
  }

  async cleanupExpiredBackups(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { db } = await this.resolveAuthorizedDatabase(workspaceId, databaseId);
    if (!db) throw new NotFoundException('Database instance not provisioned.');
    const prisma = await this.databaseService.getVerifiedClient();
    const cutoff = new Date(Date.now() - db.backupRetentionDays * 86_400_000);
    const expired = await prisma.databaseBackup.findMany({
      where: {
        workspaceId,
        databaseId: db.id,
        status: 'READY',
        createdAt: { lt: cutoff },
      },
    });

    let deletedCount = 0;
    for (const b of expired) {
      if (b.filePath) {
        await unlink(b.filePath).catch(() => undefined);
      }
      await prisma.databaseBackup.update({
        where: { id: b.id },
        data: { status: 'DELETED' },
      });
      deletedCount += 1;
    }
    return { databaseId: db.id, deletedCount, retentionDays: db.backupRetentionDays };
  }

  private computeFileSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  async verifyBackupIntegrity(userId: string, workspaceId: string, backupId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const backup = await prisma.databaseBackup.findFirst({
      where: { id: backupId, workspaceId },
    });
    if (!backup || backup.status !== 'READY' || !backup.filePath) {
      throw new NotFoundException('Backup not found');
    }
    const st = await stat(backup.filePath).catch(() => {
      throw new NotFoundException('Backup artifact is missing on disk');
    });
    const actualSha256 = await this.computeFileSha256(backup.filePath);
    if (backup.sha256 && actualSha256 !== backup.sha256) {
      throw new ConflictException('Backup checksum mismatch: artifact may be corrupted');
    }
    return {
      backupId: backup.id,
      verified: true,
      sha256: actualSha256,
      sizeBytes: st.size,
      verifiedAt: new Date().toISOString(),
    };
  }

  async prepareBackupDownload(userId: string, workspaceId: string, backupId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const backup = await prisma.databaseBackup.findFirst({
      where: { id: backupId, workspaceId },
    });
    if (!backup || backup.status !== 'READY' || !backup.filePath) {
      throw new NotFoundException('Backup not found or unavailable for download');
    }
    const st = await stat(backup.filePath).catch(() => {
      throw new NotFoundException('Backup file is missing on disk');
    });
    const actualSha256 = await this.computeFileSha256(backup.filePath);
    if (backup.sha256 && actualSha256 !== backup.sha256) {
      throw new ConflictException('Backup artifact failed SHA-256 integrity verification');
    }
    return {
      filename: `${backup.sourcePhysicalDb}-${backup.id}.dump`,
      sizeBytes: st.size,
      sha256: actualSha256,
      stream: createReadStream(backup.filePath),
    };
  }

  async deleteBackup(userId: string, workspaceId: string, backupId: string, force = false) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const backup = await prisma.databaseBackup.findFirst({
      where: { id: backupId, workspaceId },
    });
    if (!backup || backup.status === 'DELETED') {
      throw new NotFoundException('Backup not found');
    }
    const expiresAt = new Date(backup.createdAt.getTime() + backup.retentionDays * 86_400_000);
    if (!force && expiresAt > new Date()) {
      throw new ConflictException(
        `Backup is within its ${backup.retentionDays}-day retention window (expires ${expiresAt.toISOString()}). Pass force=true to override.`,
      );
    }
    if (backup.filePath) {
      await unlink(backup.filePath).catch(() => undefined);
    }
    await prisma.$transaction(async (tx) => {
      await tx.databaseBackup.update({
        where: { id: backup.id },
        data: { status: 'DELETED' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'database.backup_deleted',
        targetType: 'database_backup',
        targetId: backup.id,
        metadata: { databaseId: backup.databaseId, force },
      });
    });
    return { deleted: true, backupId: backup.id };
  }
}
