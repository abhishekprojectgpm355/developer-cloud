import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';
import { LocalAuthorizedBackupDestination } from './backup-destination.boundary';

export type DependencyHealthState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'STALE'
  | 'UNKNOWN';

export interface ServiceProbeResult {
  service: string;
  category: string;
  status: DependencyHealthState;
  latencyMs: number | null;
  detail: string;
  checkedAt: string;
}

async function probeHttp(
  url: string,
  timeoutMs = 2000,
): Promise<{ ok: boolean; statusCode?: number; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    await res.body?.cancel().catch(() => undefined);
    return {
      ok: res.status < 500,
      statusCode: res.status,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'unreachable',
    };
  }
}

@Injectable()
export class OperationsReliabilityService {
  private readonly localBackupDest = new LocalAuthorizedBackupDestination();
  private publicStatusRefresh?: ReturnType<OperationsReliabilityService['buildStatusPageData']>;
  private publicStatusCache?: {
    data: Awaited<ReturnType<OperationsReliabilityService['buildStatusPageData']>>;
    expiresAt: number;
  };

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly valkeyService: ValkeyService,
  ) {}

  async getPlatformHealthMatrix() {
    const now = new Date();
    const checkedAt = now.toISOString();
    const probes: ServiceProbeResult[] = [];

    // 1. PostgreSQL
    const dbStart = Date.now();
    let dbHealthy = false;
    try {
      const prisma = await this.databaseService.getVerifiedClient();
      await prisma.$queryRaw`SELECT 1`;
      dbHealthy = true;
      probes.push({
        service: 'postgresql',
        category: 'Core Data',
        status: 'HEALTHY',
        latencyMs: Date.now() - dbStart,
        detail: 'Control-plane PostgreSQL responding.',
        checkedAt,
      });
    } catch (err) {
      probes.push({
        service: 'postgresql',
        category: 'Core Data',
        status: 'UNAVAILABLE',
        latencyMs: Date.now() - dbStart,
        detail: err instanceof Error ? err.message : 'DB unreachable',
        checkedAt,
      });
    }

    // 2. Valkey
    const vkStart = Date.now();
    try {
      if (!await this.valkeyService.ping()) throw new Error('Valkey PING failed.');
      probes.push({
        service: 'valkey',
        category: 'Cache & Queue',
        status: 'HEALTHY',
        latencyMs: Date.now() - vkStart,
        detail: 'Valkey PING succeeded.',
        checkedAt,
      });
    } catch (err) {
      probes.push({
        service: 'valkey',
        category: 'Cache & Queue',
        status: 'UNAVAILABLE',
        latencyMs: Date.now() - vkStart,
        detail: err instanceof Error ? err.message : 'Valkey unreachable',
        checkedAt,
      });
    }

    // 3. Bounded parallel HTTP dependency probes
    const [s3Probe, kcProbe, regProbe, webProbe] = await Promise.all([
      probeHttp(process.env.S3_ENDPOINT?.trim() || 'http://127.0.0.1:8333/'),
      probeHttp(process.env.KEYCLOAK_URL?.trim() || 'http://127.0.0.1:8080/health/ready'),
      probeHttp(process.env.REGISTRY_URL?.trim() || 'http://127.0.0.1:5000/v2/'),
      probeHttp(process.env.WEB_BASE_URL?.trim() || 'http://127.0.0.1:3000/'),
    ]);

    probes.push(
      {
        service: 'object-storage',
        category: 'Storage',
        status: s3Probe.ok ? 'HEALTHY' : 'UNAVAILABLE',
        latencyMs: s3Probe.latencyMs,
        detail: s3Probe.ok ? `HTTP ${s3Probe.statusCode}` : (s3Probe.error ?? 'unreachable'),
        checkedAt,
      },
      {
        service: 'app-auth-keycloak',
        category: 'Authentication',
        status: kcProbe.ok ? 'HEALTHY' : 'DEGRADED',
        latencyMs: kcProbe.latencyMs,
        detail: kcProbe.ok ? `HTTP ${kcProbe.statusCode}` : (kcProbe.error ?? 'unreachable'),
        checkedAt,
      },
      {
        service: 'container-registry',
        category: 'Deployments',
        status: regProbe.ok ? 'HEALTHY' : 'DEGRADED',
        latencyMs: regProbe.latencyMs,
        detail: regProbe.ok ? `HTTP ${regProbe.statusCode}` : (regProbe.error ?? 'unreachable'),
        checkedAt,
      },
      {
        service: 'web-dashboard',
        category: 'Control Plane',
        status: webProbe.ok ? 'HEALTHY' : 'DEGRADED',
        latencyMs: webProbe.latencyMs,
        detail: webProbe.ok ? `HTTP ${webProbe.statusCode}` : (webProbe.error ?? 'unreachable'),
        checkedAt,
      },
    );

    // 4. Worker heartbeat, scheduler, backup, billing, managed apps
    if (dbHealthy) {
      const prisma = await this.databaseService.getVerifiedClient();
      const [
        lastMeter,
        lastScheduleRun,
        lastBackup,
        webhookFailures,
        activeApps,
        waitingJobs,
        failedOps,
      ] = await Promise.all([
        prisma.meteringRunRecord.findFirst({ orderBy: { startedAt: 'desc' } }),
        prisma.scheduledJobRun.findFirst({ orderBy: { startedAt: 'desc' } }),
        prisma.platformBackupExecution.findFirst({
          where: { restoreEligible: true, status: { in: ['SUCCEEDED', 'VERIFIED'] } },
          orderBy: { completedAt: 'desc' },
        }),
        prisma.paymentWebhookEvent.count({ where: { status: 'FAILED' } }),
        prisma.resource.count({ where: { type: 'CONTAINER_APP', status: 'READY' } }),
        prisma.queueJob.count({ where: { status: 'WAITING' } }),
        prisma.resourceOperation.count({ where: { status: 'FAILED' } }),
      ]);

      const meterAgeSec = lastMeter?.startedAt
        ? Math.floor((now.getTime() - lastMeter.startedAt.getTime()) / 1000)
        : null;
      probes.push({
        service: 'background-worker',
        category: 'Workers & Queues',
        status:
          meterAgeSec === null
            ? 'UNKNOWN'
            : meterAgeSec <= 900
              ? 'HEALTHY'
              : 'STALE',
        latencyMs: null,
        detail:
          meterAgeSec === null
            ? 'No metering heartbeat recorded yet.'
            : `Last heartbeat ${meterAgeSec}s ago; waiting jobs=${waitingJobs}.`,
        checkedAt,
      });

      probes.push({
        service: 'scheduler',
        category: 'Workers & Queues',
        status: lastScheduleRun ? 'HEALTHY' : 'UNKNOWN',
        latencyMs: null,
        detail: lastScheduleRun
          ? `Latest schedule run ${lastScheduleRun.status} at ${lastScheduleRun.startedAt.toISOString()}.`
          : 'No schedule runs recorded yet.',
        checkedAt,
      });

      const backupAgeHours = lastBackup?.completedAt
        ? (now.getTime() - lastBackup.completedAt.getTime()) / 3_600_000
        : null;
      probes.push({
        service: 'backup-subsystem',
        category: 'Backup & DR',
        status:
          backupAgeHours === null
            ? 'DEGRADED'
            : backupAgeHours <= 24
              ? 'HEALTHY'
              : 'STALE',
        latencyMs: null,
        detail:
          backupAgeHours === null
            ? 'No verified platform backup recorded yet.'
            : `Latest verified backup ${backupAgeHours.toFixed(2)}h ago.`,
        checkedAt,
      });

      probes.push({
        service: 'billing-subsystem',
        category: 'Commercial',
        status: webhookFailures === 0 ? 'HEALTHY' : 'DEGRADED',
        latencyMs: null,
        detail: `Webhook failures=${webhookFailures}.`,
        checkedAt,
      });

      probes.push({
        service: 'managed-applications',
        category: 'Runtime',
        status: 'HEALTHY',
        latencyMs: null,
        detail: `Running applications=${activeApps}; failed operations=${failedOps}.`,
        checkedAt,
      });
    }

    const freeMemMb = Math.round(os.freemem() / (1024 * 1024));
    const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
    const destStatus = await this.localBackupDest.checkAvailability();

    const overallStatus = probes.some((p) => p.status === 'UNAVAILABLE')
      ? 'PARTIAL_OUTAGE'
      : probes.some((p) => p.status === 'DEGRADED' || p.status === 'STALE')
        ? 'DEGRADED_PERFORMANCE'
        : 'OPERATIONAL';

    return {
      overallStatus,
      checkedAt,
      hostResources: {
        freeMemoryMb: freeMemMb,
        totalMemoryMb: totalMemMb,
        memoryPressurePercent: Math.round(((totalMemMb - freeMemMb) / Math.max(1, totalMemMb)) * 100),
        backupDestinationAvailable: destStatus.available,
        backupDestinationFreeBytes: destStatus.freeBytes,
      },
      probes,
    };
  }

  async raiseOrDeduplicateAlert(input: {
    dedupKey: string;
    alertType: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    serviceName: string;
    title: string;
    description: string;
    cooldownMinutes?: number;
    metadata?: Record<string, unknown>;
  }) {
    const prisma = await this.databaseService.getVerifiedClient();
    const now = new Date();
    const cooldownUntil = new Date(now.getTime() + (input.cooldownMinutes ?? 15) * 60_000);

    const existing = await prisma.platformOperationalAlert.findUnique({
      where: { dedupKey: input.dedupKey },
    });
    if (existing && existing.status !== 'RESOLVED') {
      return {
        deduplicated: true,
        alert: await prisma.platformOperationalAlert.update({
          where: { id: existing.id },
          data: {
            occurrenceCount: { increment: 1 },
            description: input.description,
            severity: input.severity,
            cooldownUntil,
          },
        }),
      };
    }

    const alert = await prisma.platformOperationalAlert.upsert({
      where: { dedupKey: input.dedupKey },
      create: {
        dedupKey: input.dedupKey,
        alertType: input.alertType,
        severity: input.severity,
        serviceName: input.serviceName,
        status: 'OPEN',
        title: input.title,
        description: input.description,
        occurrenceCount: 1,
        cooldownUntil,
        metadata: (input.metadata ?? {}) as never,
      },
      update: {
        status: 'OPEN',
        severity: input.severity,
        title: input.title,
        description: input.description,
        occurrenceCount: { increment: 1 },
        cooldownUntil,
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        resolvedAt: null,
        resolvedByUserId: null,
        metadata: (input.metadata ?? {}) as never,
      },
    });
    return { deduplicated: false, alert };
  }

  async evaluateOperationalAlerts() {
    const matrix = await this.getPlatformHealthMatrix();
    const triggered: string[] = [];

    for (const probe of matrix.probes) {
      if (probe.status === 'UNAVAILABLE' || probe.status === 'STALE') {
        await this.raiseOrDeduplicateAlert({
          dedupKey: `health:${probe.service}`,
          alertType: 'SERVICE_HEALTH_DEGRADED',
          severity: probe.status === 'UNAVAILABLE' ? 'CRITICAL' : 'WARNING',
          serviceName: probe.service,
          title: `${probe.service} is ${probe.status}`,
          description: probe.detail,
        });
        triggered.push(probe.service);
      }
    }

    if (matrix.hostResources.memoryPressurePercent >= 92) {
      await this.raiseOrDeduplicateAlert({
        dedupKey: 'host:memory-pressure',
        alertType: 'HIGH_MEMORY_PRESSURE',
        severity: 'WARNING',
        serviceName: 'host-runtime',
        title: `High host memory pressure (${matrix.hostResources.memoryPressurePercent}%)`,
        description: `Free memory is ${matrix.hostResources.freeMemoryMb} MiB of ${matrix.hostResources.totalMemoryMb} MiB.`,
      });
      triggered.push('host-memory');
    }

    return { evaluatedAt: matrix.checkedAt, overallStatus: matrix.overallStatus, triggered };
  }

  async listAlerts(status?: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.platformOperationalAlert.findMany({
      where: status ? { status } : undefined,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 50,
    });
  }

  async acknowledgeAlert(actorUserId: string, alertId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const alert = await prisma.platformOperationalAlert.findUnique({ where: { id: alertId } });
    if (!alert) throw new NotFoundException('Operational alert not found.');
    return prisma.platformOperationalAlert.update({
      where: { id: alertId },
      data: { status: 'ACKNOWLEDGED', acknowledgedByUserId: actorUserId, acknowledgedAt: new Date() },
    });
  }

  async resolveAlert(actorUserId: string, alertId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const alert = await prisma.platformOperationalAlert.findUnique({ where: { id: alertId } });
    if (!alert) throw new NotFoundException('Operational alert not found.');
    return prisma.platformOperationalAlert.update({
      where: { id: alertId },
      data: { status: 'RESOLVED', resolvedByUserId: actorUserId, resolvedAt: new Date() },
    });
  }

  async createIncident(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      severity: 'MINOR' | 'MAJOR' | 'CRITICAL';
      affectedServices: string[];
      title: string;
      internalSummary: string;
      customerSafeSummary: string;
      isCustomerVisible?: boolean;
    },
  ) {
    if (!input.title?.trim() || !input.internalSummary?.trim() || !input.customerSafeSummary?.trim()) {
      throw new BadRequestException('Title, internalSummary, and customerSafeSummary are required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const incidentNumber = `INC-${datePart}-${randomUUID().slice(0, 4).toUpperCase()}`;

    const incident = await prisma.$transaction(async (tx) => {
      const inc = await tx.platformIncident.create({
        data: {
          incidentNumber,
          severity: input.severity,
          affectedServices: input.affectedServices,
          status: 'INVESTIGATING',
          title: input.title.trim(),
          internalSummary: input.internalSummary.trim(),
          customerSafeSummary: input.customerSafeSummary.trim(),
          isCustomerVisible: Boolean(input.isCustomerVisible),
          createdByUserId: actorUserId,
        },
      });
      await tx.platformIncidentUpdate.create({
        data: {
          incidentId: inc.id,
          status: 'INVESTIGATING',
          internalNote: input.internalSummary.trim(),
          customerSafeNote: input.customerSafeSummary.trim(),
          authorUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.incident.create',
          targetType: 'platform_incident',
          targetId: inc.id,
          reason: input.title.trim(),
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { incidentNumber, severity: input.severity },
        },
      });
      return inc;
    });
    return incident;
  }

  async addIncidentUpdate(
    actorUserId: string,
    incidentId: string,
    input: {
      status: 'INVESTIGATING' | 'IDENTIFIED' | 'MONITORING' | 'RESOLVED';
      internalNote: string;
      customerSafeNote: string;
    },
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const inc = await prisma.platformIncident.findUnique({ where: { id: incidentId } });
    if (!inc) throw new NotFoundException('Incident not found.');

    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await tx.platformIncidentUpdate.create({
        data: {
          incidentId,
          status: input.status,
          internalNote: input.internalNote.trim(),
          customerSafeNote: input.customerSafeNote.trim(),
          authorUserId: actorUserId,
        },
      });
      return tx.platformIncident.update({
        where: { id: incidentId },
        data: {
          status: input.status,
          acknowledgedAt: inc.acknowledgedAt ?? now,
          resolvedAt: input.status === 'RESOLVED' ? now : inc.resolvedAt,
        },
        include: { updates: { orderBy: { createdAt: 'asc' } } },
      });
    });
  }

  async listIncidents() {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.platformIncident.findMany({
      orderBy: { detectedAt: 'desc' },
      take: 30,
      include: { updates: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async createMaintenanceNotice(
    actorUserId: string,
    input: {
      title: string;
      affectedServices: string[];
      customerSafeMessage: string;
      scheduledStart: string;
      scheduledEnd: string;
    },
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.maintenanceNotice.create({
      data: {
        title: input.title.trim(),
        affectedServices: input.affectedServices,
        customerSafeMessage: input.customerSafeMessage.trim(),
        scheduledStart: new Date(input.scheduledStart),
        scheduledEnd: new Date(input.scheduledEnd),
        createdByUserId: actorUserId,
      },
    });
  }

  async getStatusPageData() {
    if (this.publicStatusCache && this.publicStatusCache.expiresAt > Date.now()) {
      return this.publicStatusCache.data;
    }
    if (!this.publicStatusRefresh) {
      this.publicStatusRefresh = this.buildStatusPageData().then((data) => {
        this.publicStatusCache = { data, expiresAt: Date.now() + 10_000 };
        return data;
      }).finally(() => {
        this.publicStatusRefresh = undefined;
      });
    }
    return this.publicStatusRefresh;
  }

  private async buildStatusPageData() {
    const [matrix, prisma] = await Promise.all([
      this.getPlatformHealthMatrix(),
      this.databaseService.getVerifiedClient(),
    ]);

    const [incidents, maintenance] = await Promise.all([
      prisma.platformIncident.findMany({
        where: { isCustomerVisible: true },
        orderBy: { detectedAt: 'desc' },
        take: 15,
        select: {
          id: true,
          incidentNumber: true,
          severity: true,
          affectedServices: true,
          status: true,
          title: true,
          customerSafeSummary: true,
          detectedAt: true,
          resolvedAt: true,
          updates: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: { id: true, status: true, customerSafeNote: true, createdAt: true },
          },
        },
      }),
      prisma.maintenanceNotice.findMany({
        orderBy: { scheduledStart: 'desc' },
        take: 10,
        select: {
          id: true,
          title: true,
          affectedServices: true,
          status: true,
          customerSafeMessage: true,
          scheduledStart: true,
          scheduledEnd: true,
        },
      }),
    ]);

    return {
      overallStatus: matrix.overallStatus,
      checkedAt: matrix.checkedAt,
      publicBetaNotice: 'Provisional private-beta status foundation; no guaranteed SLA.',
      services: matrix.probes.map((p) => ({
        service: p.service,
        category: p.category,
        status: p.status,
      })),
      incidents,
      maintenance,
    };
  }
}
