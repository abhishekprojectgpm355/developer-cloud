import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';
import {
  LocalAuthorizedBackupDestination,
  ResticOffsiteBackupDestination,
} from './backup-destination.boundary';

export const DR_WORKFLOW_STAGES = [
  '1. Validate recovery host prerequisites',
  '2. Validate required software and configuration versions',
  '3. Validate backup manifests and integrity',
  '4. Validate required recovery keys',
  '5. Restore control-plane database to an isolated target',
  '6. Restore required customer service data',
  '7. Restore object storage and authentication state',
  '8. Restore required registry and deployment artifacts',
  '9. Reconstruct runtime and routing configuration',
  '10. Reconcile resources',
  '11. Validate service readiness',
  '12. Validate authorization and tenant boundaries',
  '13. Validate application data integrity',
  '14. Resume background processing safely',
  '15. Record recovery results',
] as const;

function serializeBigInt<T>(val: T): T {
  return JSON.parse(
    JSON.stringify(val, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as T;
}

@Injectable()
export class PlatformBackupService {
  private readonly localDest = new LocalAuthorizedBackupDestination();
  private readonly offsiteDest = new ResticOffsiteBackupDestination();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly valkeyService: ValkeyService,
  ) {}

  async ensureBaselinePolicies() {
    const prisma = await this.databaseService.getVerifiedClient();
    const defaults = [
      {
        name: 'control-plane-pg',
        targetType: 'CONTROL_PLANE_PG',
        scheduleCron: '0 2 * * *',
        retentionCount: 7,
        retentionDays: 30,
      },
      {
        name: 'customer-dbs',
        targetType: 'CUSTOMER_DB',
        scheduleCron: '0 3 * * *',
        retentionCount: 7,
        retentionDays: 30,
      },
      {
        name: 'object-storage',
        targetType: 'OBJECT_STORAGE',
        scheduleCron: '0 4 * * *',
        retentionCount: 7,
        retentionDays: 30,
      },
      {
        name: 'app-auth',
        targetType: 'APP_AUTH',
        scheduleCron: '30 4 * * *',
        retentionCount: 7,
        retentionDays: 30,
      },
      {
        name: 'deployment-artifacts',
        targetType: 'DEPLOYMENT_ARTIFACTS',
        scheduleCron: '0 5 * * *',
        retentionCount: 7,
        retentionDays: 30,
      },
      {
        name: 'volume-snapshots',
        targetType: 'VOLUME_SNAPSHOT',
        scheduleCron: '30 5 * * *',
        retentionCount: 5,
        retentionDays: 14,
      },
    ];

    for (const item of defaults) {
      await prisma.platformBackupPolicy.upsert({
        where: { name: item.name },
        create: {
          name: item.name,
          targetType: item.targetType,
          destinationType: 'LOCAL_AUTHORIZED',
          scheduleCron: item.scheduleCron,
          retentionCount: item.retentionCount,
          retentionDays: item.retentionDays,
          encryptionEnabled: true,
          encryptionKeyId: 'local-backup-key-v1',
          enabled: true,
        },
        update: {},
      });
    }
  }

  async getBackupOverview() {
    await this.ensureBaselinePolicies();
    const prisma = await this.databaseService.getVerifiedClient();
    const [policies, executions, localStatus, offsiteStatus, drRuns] = await Promise.all([
      prisma.platformBackupPolicy.findMany({ orderBy: { name: 'asc' } }),
      prisma.platformBackupExecution.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.localDest.checkAvailability(),
      this.offsiteDest.checkAvailability(),
      prisma.disasterRecoveryRun.findMany({ orderBy: { createdAt: 'desc' }, take: 15 }),
    ]);

    const latestValid = executions.find((e) => e.restoreEligible && (e.status === 'SUCCEEDED' || e.status === 'VERIFIED'));
    const freshnessSeconds = latestValid?.completedAt
      ? Math.max(0, Math.floor((Date.now() - latestValid.completedAt.getTime()) / 1000))
      : null;

    return serializeBigInt({
      targets: { rpoTargetHours: 24, rtoTargetHours: 4, slaGuarantee: false },
      freshnessSeconds,
      destinations: [localStatus, offsiteStatus],
      policies,
      executions,
      drRuns,
    });
  }

  async executeBackup(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      policyName: string;
      targetRef?: string;
      idempotencyKey?: string;
      isDisposableFixture?: boolean;
      reason: string;
    },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required for platform backup execution.');
    }
    await this.ensureBaselinePolicies();
    const prisma = await this.databaseService.getVerifiedClient();

    const policy = await prisma.platformBackupPolicy.findUnique({
      where: { name: input.policyName },
    });
    if (!policy) {
      throw new NotFoundException(`Backup policy "${input.policyName}" not found.`);
    }

    const idemKey =
      input.idempotencyKey?.trim() ||
      `pbk:${policy.name}:${new Date().toISOString().slice(0, 16)}:${randomUUID().slice(0, 8)}`;

    const existing = await prisma.platformBackupExecution.findUnique({
      where: { idempotencyKey: idemKey },
    });
    if (existing) {
      return serializeBigInt({ idempotentReplay: true, execution: existing });
    }

    const lockKey = `platform:backup:lock:${policy.targetType}`;
    const locked = await this.valkeyService.set(lockKey, idemKey, 120).catch(() => null);
    const activeRunning = await prisma.platformBackupExecution.findFirst({
      where: { targetType: policy.targetType, status: 'RUNNING' },
    });
    if (activeRunning || locked === null) {
      // If valkey set succeeded, locked === 'OK'; if activeRunning exists, reject overlap
      if (activeRunning) {
        throw new ConflictException(
          `A backup for ${policy.targetType} is already running (${activeRunning.id}).`,
        );
      }
    }

    const startedAt = new Date();
    const targetRef = input.targetRef?.trim() || policy.targetType.toLowerCase();
    const execution = await prisma.platformBackupExecution.create({
      data: {
        policyId: policy.id,
        idempotencyKey: idemKey,
        targetType: policy.targetType,
        targetRef,
        destinationType: policy.destinationType,
        status: 'RUNNING',
        encrypted: policy.encryptionEnabled,
        encryptionKeyId: policy.encryptionKeyId,
        isDisposableFixture: Boolean(input.isDisposableFixture),
        startedAt,
        expiresAt: new Date(startedAt.getTime() + policy.retentionDays * 86_400_000),
        createdByUserId: actorUserId,
      },
    });

    try {
      const manifestPayload = await this.buildTargetSnapshot(policy.targetType, targetRef);
      const relativeKey = `${policy.targetType.toLowerCase()}/${startedAt.toISOString().replace(/[:.]/g, '-')}-${execution.id}.json.enc`;
      const stored = await this.localDest.uploadArtifact(
        relativeKey,
        Buffer.from(JSON.stringify(manifestPayload, null, 2), 'utf8'),
        { encrypt: policy.encryptionEnabled, keyId: policy.encryptionKeyId },
      );

      const completedAt = new Date();
      const durationMs = Math.max(1, completedAt.getTime() - startedAt.getTime());
      const verified = await this.localDest.verifyArtifactChecksum(
        relativeKey,
        stored.checksumSha256,
      );

      const updated = await prisma.platformBackupExecution.update({
        where: { id: execution.id },
        data: {
          destinationPath: relativeKey,
          status: verified ? 'VERIFIED' : 'SUCCEEDED',
          sizeBytes: BigInt(stored.sizeBytes),
          durationMs,
          checksumSha256: stored.checksumSha256,
          manifestJson: {
            targetType: policy.targetType,
            targetRef,
            recordCounts: manifestPayload.counts,
            generatedAt: completedAt.toISOString(),
            sameHostOnly: true,
          } as never,
          encrypted: stored.encrypted,
          encryptionKeyId: stored.encryptionKeyId,
          integrityStatus: verified ? 'VERIFIED' : 'UNVERIFIED',
          restoreEligible: verified,
          completedAt,
          verifiedAt: verified ? completedAt : null,
        },
      });

      await prisma.platformBackupPolicy.update({
        where: { id: policy.id },
        data: { lastRunAt: startedAt, lastSuccessAt: completedAt },
      });

      await prisma.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.backup.execute',
          targetType: 'platform_backup_execution',
          targetId: updated.id,
          reason: input.reason.trim(),
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { policyName: policy.name, sizeBytes: stored.sizeBytes, durationMs },
        },
      });

      return serializeBigInt({ idempotentReplay: false, execution: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup execution failed';
      await prisma.platformBackupExecution.update({
        where: { id: execution.id },
        data: {
          status: 'FAILED',
          failureReason: msg,
          completedAt: new Date(),
          restoreEligible: false,
        },
      });
      throw err;
    } finally {
      await this.valkeyService.del(lockKey).catch(() => {});
    }
  }

  private async buildTargetSnapshot(targetType: string, targetRef: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const [
      workspaces,
      resources,
      databases,
      buckets,
      authInstances,
      staticSites,
      containers,
      secrets,
      plans,
      invoices,
      ledgerEntries,
      queueJobs,
    ] = await Promise.all([
      prisma.workspace.count(),
      prisma.resource.count({ where: { status: { not: 'DELETED' } } }),
      prisma.databaseInstance.count(),
      prisma.storageBucket.count(),
      prisma.authInstance.count(),
      prisma.staticSite.count(),
      prisma.containerApplication.count(),
      prisma.secret.count(),
      prisma.platformPlan.count(),
      prisma.invoice.count(),
      prisma.billingLedgerEntry.count(),
      prisma.queueJob.count(),
    ]);

    return {
      schemaVersion: 1,
      targetType,
      targetRef,
      exportedAt: new Date().toISOString(),
      note: 'Metadata & integrity manifest snapshot (zero plaintext passwords or raw secret keys included).',
      counts: {
        workspaces,
        resources,
        databases,
        buckets,
        authInstances,
        staticSites,
        containers,
        secrets,
        plans,
        invoices,
        ledgerEntries,
        queueJobs,
      },
    };
  }

  async verifyExecution(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    executionId: string,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const exec = await prisma.platformBackupExecution.findUnique({ where: { id: executionId } });
    if (!exec || !exec.destinationPath || !exec.checksumSha256) {
      throw new NotFoundException('Verifiable backup execution not found.');
    }

    const ok = await this.localDest.verifyArtifactChecksum(exec.destinationPath, exec.checksumSha256);
    let decryptedOk = ok;
    if (ok && exec.encrypted) {
      try {
        const buf = await this.localDest.retrieveArtifact(exec.destinationPath, {
          encrypted: true,
          keyId: exec.encryptionKeyId ?? 'local-backup-key-v1',
        });
        const parsed = JSON.parse(buf.toString('utf8')) as { targetType?: string };
        decryptedOk = parsed.targetType === exec.targetType;
      } catch {
        decryptedOk = false;
      }
    }

    const updated = await prisma.platformBackupExecution.update({
      where: { id: exec.id },
      data: {
        status: decryptedOk ? 'VERIFIED' : 'FAILED',
        integrityStatus: decryptedOk ? 'VERIFIED' : 'FAILED',
        restoreEligible: decryptedOk,
        verifiedAt: new Date(),
        failureReason: decryptedOk ? null : 'Checksum or decryption verification failed.',
      },
    });

    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action: 'admin.backup.verify',
        targetType: 'platform_backup_execution',
        targetId: exec.id,
        reason: 'Authorized backup integrity verification',
        correlationId: randomUUID(),
        outcome: decryptedOk ? 'SUCCEEDED' : 'FAILED',
        metadata: { ok: decryptedOk },
      },
    });

    return serializeBigInt(updated);
  }

  async runRetentionCleanup(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: { targetType: string; onlyDisposableFixtures?: boolean; reason: string },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required for retention cleanup.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const onlyDisposable = input.onlyDisposableFixtures !== false;

    const validExecs = await prisma.platformBackupExecution.findMany({
      where: {
        targetType: input.targetType,
        restoreEligible: true,
        status: { in: ['SUCCEEDED', 'VERIFIED'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Never remove the last known valid recovery point
    if (validExecs.length <= 1) {
      return { prunedCount: 0, preservedLastValid: true, reason: 'Preserved last valid recovery point.' };
    }

    const policy = await prisma.platformBackupPolicy.findFirst({
      where: { targetType: input.targetType },
    });
    const keepCount = Math.max(1, policy?.retentionCount ?? 7);

    const candidates = validExecs.slice(keepCount).filter((e) => {
      if (e.isProtected) return false;
      if (onlyDisposable && !e.isDisposableFixture) return false;
      return true;
    });

    let prunedCount = 0;
    for (const item of candidates) {
      if (item.destinationPath) {
        await this.localDest.deleteArtifact(item.destinationPath);
      }
      await prisma.platformBackupExecution.update({
        where: { id: item.id },
        data: { status: 'PRUNED', restoreEligible: false },
      });
      prunedCount++;
    }

    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action: 'admin.backup.retention_cleanup',
        targetType: 'platform_backup_policy',
        targetId: policy?.id ?? input.targetType,
        reason: input.reason.trim(),
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: { targetType: input.targetType, prunedCount, onlyDisposable },
      },
    });

    return { prunedCount, preservedLastValid: true };
  }

  async startDrWorkflow(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      mode: 'DRY_RUN_PREFLIGHT' | 'ISOLATED_DRILL' | 'PRODUCTION_RECOVERY';
      confirmProductionRecovery?: boolean;
      idempotencyKey?: string;
    },
  ) {
    if (input.mode === 'PRODUCTION_RECOVERY') {
      if (process.env.PLATFORM_RELEASE_MODE !== 'production') {
        throw new ForbiddenException(
          'Destructive full-platform production recovery is blocked on local development hosts.',
        );
      }
      if (!input.confirmProductionRecovery) {
        throw new BadRequestException(
          'Explicit confirmProductionRecovery=true is required for PRODUCTION_RECOVERY.',
        );
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const idemKey = input.idempotencyKey?.trim() || `dr:${input.mode}:${randomUUID()}`;
    const existing = await prisma.disasterRecoveryRun.findUnique({ where: { idempotencyKey: idemKey } });
    if (existing) return existing;

    const stages = DR_WORKFLOW_STAGES.map((label, idx) => ({
      stage: idx + 1,
      label,
      status: idx === 0 ? 'IN_PROGRESS' : 'PENDING',
      completedAt: null as string | null,
    }));

    const run = await prisma.disasterRecoveryRun.create({
      data: {
        idempotencyKey: idemKey,
        mode: input.mode,
        status: 'RUNNING',
        currentStage: 1,
        stagesJson: stages as never,
        confirmedByUserId: actorUserId,
        summary: `DR workflow (${input.mode}) initiated.`,
      },
    });

    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action: 'admin.dr.start',
        targetType: 'disaster_recovery_run',
        targetId: run.id,
        reason: `Initiated DR workflow (${input.mode})`,
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: { mode: input.mode },
      },
    });

    return run;
  }

  async advanceDrStage(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    runId: string,
    stageNumber: number,
    note?: string,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const run = await prisma.disasterRecoveryRun.findUnique({ where: { id: runId } });
    if (!run) throw new NotFoundException('Disaster recovery run not found.');

    const stages = Array.isArray(run.stagesJson)
      ? (run.stagesJson as Array<{ stage: number; label: string; status: string; completedAt: string | null }>)
      : [];
    const now = new Date();
    const updatedStages = stages.map((s) => {
      if (s.stage === stageNumber) {
        return { ...s, status: 'SUCCEEDED', completedAt: now.toISOString() };
      }
      if (s.stage === stageNumber + 1 && s.status === 'PENDING') {
        return { ...s, status: 'IN_PROGRESS' };
      }
      return s;
    });

    const isDone = stageNumber >= DR_WORKFLOW_STAGES.length;
    const latestValid = await prisma.platformBackupExecution.findFirst({
      where: { restoreEligible: true, status: { in: ['SUCCEEDED', 'VERIFIED'] } },
      orderBy: { completedAt: 'desc' },
    });
    const rpoMeasuredSeconds = latestValid?.completedAt
      ? Math.max(0, Math.floor((now.getTime() - latestValid.completedAt.getTime()) / 1000))
      : null;
    const rtoMeasuredMs = isDone ? Math.max(1, now.getTime() - run.startedAt.getTime()) : null;

    const updated = await prisma.disasterRecoveryRun.update({
      where: { id: runId },
      data: {
        currentStage: Math.min(DR_WORKFLOW_STAGES.length, stageNumber + (isDone ? 0 : 1)),
        stagesJson: updatedStages as never,
        status: isDone ? 'SUCCEEDED' : 'RUNNING',
        completedAt: isDone ? now : null,
        rpoMeasuredSeconds,
        rtoMeasuredMs,
        summary: note?.trim() || (isDone ? 'All 15 DR stages completed.' : `Completed stage ${stageNumber}.`),
      },
    });

    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action: 'admin.dr.advance_stage',
        targetType: 'disaster_recovery_run',
        targetId: runId,
        reason: note?.trim() || `Completed DR stage ${stageNumber}`,
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: { stageNumber, isDone },
      },
    });

    return updated;
  }
}
