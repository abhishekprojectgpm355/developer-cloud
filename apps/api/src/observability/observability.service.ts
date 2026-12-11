import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  downsampleTimeSeries,
  sanitizeLogMessage,
  TELEMETRY_ENGINE_STATUS,
  TELEMETRY_RETENTION_DEFAULTS,
} from '@cloud/provisioning';
import { AuditService } from '../workspaces/audit.service';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class ObservabilityService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  async getOverview(
    userId: string,
    workspaceId: string,
    filters: { projectId?: string; environmentId?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    const [config, healthSummary, openIncidents, totalLogs, logBytesAgg, totalMetrics, pipelineGroups] =
      await Promise.all([
        prisma.telemetryWorkspaceConfig.findUnique({ where: { workspaceId } }),
        this.listResourceHealth(userId, workspaceId, filters),
        prisma.alertIncident.count({ where: { workspaceId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } } }),
        prisma.operationalLogEntry.count({ where: { workspaceId } }),
        prisma.operationalLogEntry.aggregate({ where: { workspaceId }, _sum: { sizeBytes: true } }),
        prisma.resourceMetricSample.count({ where: { workspaceId } }),
        prisma.pipelineRun.groupBy({ by: ['status'], where: { workspaceId }, _count: { _all: true } }),
      ]);

    const stateCounts = {
      HEALTHY: 0,
      DEGRADED: 0,
      UNHEALTHY: 0,
      STOPPED: 0,
      STALE: 0,
      UNAVAILABLE: 0,
    };
    for (const item of healthSummary.resources) {
      stateCounts[item.state] = (stateCounts[item.state] ?? 0) + 1;
    }

    const pipelineSummary: Record<string, number> = {};
    for (const g of pipelineGroups) {
      pipelineSummary[g.status] = g._count._all;
    }

    return {
      engineStatus: {
        activeBackend: TELEMETRY_ENGINE_STATUS.activeBackend,
        displayName: 'Developer Cloud Monitoring',
        description: 'Automated resource health checks, historical metrics, redacted logs, and threshold alerts.',
        engines: [
          {
            name: 'Metrics & Health Collection',
            status: 'ACTIVE',
            configured: true,
            reason: 'Active with bounded 24h local retention.',
          },
          {
            name: 'In-Dashboard Alerts',
            status: 'ACTIVE',
            configured: true,
            reason: 'Active with durable incident deduplication.',
          },
          {
            name: 'External Notifications (Email / Webhook)',
            status: 'DISABLED',
            configured: false,
            reason: 'Disabled in Local Preview.',
          },
        ],
      },
      retentionDefaults: TELEMETRY_RETENTION_DEFAULTS,
      config: config ?? {
        workspaceId,
        samplingIntervalSec: TELEMETRY_RETENTION_DEFAULTS.samplingIntervalSec,
        retentionHours: TELEMETRY_RETENTION_DEFAULTS.retentionHours,
        maxSamplesPerResource: TELEMETRY_RETENTION_DEFAULTS.maxSamplesPerResource,
        maxLogBytes: TELEMETRY_RETENTION_DEFAULTS.maxLogBytesPerWorkspace,
        appIngestionEnabled: false,
        lastCollectionAt: null,
        lastCollectionStatus: null,
      },
      healthCounts: stateCounts,
      totalResources: healthSummary.resources.length,
      openIncidents,
      telemetryConsumption: {
        metricSamples: totalMetrics,
        logEntries: totalLogs,
        logBytes: logBytesAgg._sum.sizeBytes ?? 0,
      },
      pipelineSummary,
    };
  }

  async listResourceHealth(
    userId: string,
    workspaceId: string,
    filters: { projectId?: string; environmentId?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const config = await prisma.telemetryWorkspaceConfig.findUnique({ where: { workspaceId } });
    const intervalSec = config?.samplingIntervalSec ?? TELEMETRY_RETENTION_DEFAULTS.samplingIntervalSec;
    const staleCutoff = new Date(
      Date.now() - intervalSec * TELEMETRY_RETENTION_DEFAULTS.staleThresholdMultiplier * 1000,
    );

    const resources = await prisma.resource.findMany({
      where: {
        workspaceId,
        isSimulation: false,
        status: { not: 'DELETED' },
        ...(filters.projectId ? { projectId: filters.projectId } : {}),
        ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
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
      },
      orderBy: { createdAt: 'desc' },
    });

    const healthSamples = await prisma.resourceHealthSample.findMany({
      where: { workspaceId, resourceId: { in: resources.map((r) => r.id) } },
      orderBy: { checkedAt: 'desc' },
      take: Math.max(50, resources.length * 2),
    });

    const latestByResource = new Map<string, (typeof healthSamples)[number]>();
    for (const hs of healthSamples) {
      if (!latestByResource.has(hs.resourceId)) {
        latestByResource.set(hs.resourceId, hs);
      }
    }

    const items = resources.map((r) => {
      const hs = latestByResource.get(r.id);
      const proj = r.environment?.project ?? null;
      const env = r.environment ? { id: r.environment.id, name: r.environment.name, slug: r.environment.slug } : null;
      if (!hs) {
        return {
          resourceId: r.id,
          name: r.name,
          type: r.type,
          status: r.status,
          project: proj,
          environment: env,
          state: 'UNAVAILABLE' as const,
          reason: 'No telemetry sample collected yet',
          latencyMs: null,
          source: null,
          checkedAt: null,
        };
      }
      const isStale = hs.checkedAt < staleCutoff;
      return {
        resourceId: r.id,
        name: r.name,
        type: r.type,
        status: r.status,
        project: proj,
        environment: env,
        state: isStale ? ('STALE' as const) : hs.state,
        reason: isStale ? `Last sample at ${hs.checkedAt.toISOString()} exceeds stale threshold` : hs.reason,
        latencyMs: hs.latencyMs,
        source: hs.source,
        checkedAt: hs.checkedAt.toISOString(),
      };
    });

    return { resources: items };
  }

  async getResourceMetrics(
    userId: string,
    workspaceId: string,
    resourceId: string,
    query: { metricKey?: string; rangeHours?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resource = await prisma.resource.findFirst({
      where: { id: resourceId, workspaceId },
      select: { id: true, name: true, type: true, status: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found in workspace');
    }

    const hours = Math.max(
      1,
      Math.min(
        TELEMETRY_RETENTION_DEFAULTS.maxQueryRangeHours,
        Number(query.rangeHours ?? 1) || 1,
      ),
    );
    const since = new Date(Date.now() - hours * 3600 * 1000);

    const distinctKeys = await prisma.resourceMetricSample.findMany({
      where: { workspaceId, resourceId },
      distinct: ['metricKey'],
      select: { metricKey: true, unit: true },
    });

    const selectedMetric =
      query.metricKey && distinctKeys.some((k) => k.metricKey === query.metricKey)
        ? query.metricKey
        : distinctKeys[0]?.metricKey ?? null;

    if (!selectedMetric) {
      return {
        resource,
        rangeHours: hours,
        selectedMetric: null,
        unit: null,
        availableMetrics: [],
        stats: { current: null, min: null, max: null, lastCollectedAt: null },
        series: [],
      };
    }

    const samples = await prisma.resourceMetricSample.findMany({
      where: {
        workspaceId,
        resourceId,
        metricKey: selectedMetric,
        collectedAt: { gte: since },
      },
      orderBy: { collectedAt: 'asc' },
      take: 1500,
    });

    const valid = samples.filter((s) => !s.isUnavailable);
    const current = valid.length > 0 ? valid[valid.length - 1]!.value : null;
    const min = valid.length > 0 ? Math.min(...valid.map((s) => s.value)) : null;
    const max = valid.length > 0 ? Math.max(...valid.map((s) => s.value)) : null;
    const lastCollectedAt = samples.length > 0 ? samples[samples.length - 1]!.collectedAt.toISOString() : null;

    const unit = distinctKeys.find((k) => k.metricKey === selectedMetric)?.unit ?? '';
    const series = downsampleTimeSeries(
      samples.map((s) => ({
        collectedAt: s.collectedAt.toISOString(),
        value: s.value,
        isUnavailable: s.isUnavailable,
      })),
    );

    return {
      resource,
      rangeHours: hours,
      selectedMetric,
      unit,
      availableMetrics: distinctKeys,
      stats: { current, min, max, lastCollectedAt },
      series,
    };
  }

  async listLogs(
    userId: string,
    workspaceId: string,
    query: {
      projectId?: string;
      environmentId?: string;
      resourceId?: string;
      serviceType?: string;
      severity?: string;
      search?: string;
      rangeHours?: string;
      limit?: string;
      offset?: string;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    const hours = Math.max(1, Math.min(168, Number(query.rangeHours ?? 24) || 24));
    const since = new Date(Date.now() - hours * 3600 * 1000);
    const limit = Math.max(1, Math.min(100, Number(query.limit ?? 50) || 50));
    const offset = Math.max(0, Number(query.offset ?? 0) || 0);

    const where = {
      workspaceId,
      occurredAt: { gte: since },
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.environmentId ? { environmentId: query.environmentId } : {}),
      ...(query.resourceId ? { resourceId: query.resourceId } : {}),
      ...(query.serviceType ? { serviceType: query.serviceType } : {}),
      ...(query.severity && ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'].includes(query.severity)
        ? { severity: query.severity as 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL' }
        : {}),
      ...(query.search && query.search.trim()
        ? { message: { contains: query.search.trim().slice(0, 120), mode: 'insensitive' as const } }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.operationalLogEntry.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.operationalLogEntry.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        ...item,
        message: sanitizeLogMessage(item.message).sanitized,
      })),
      total,
      limit,
      offset,
    };
  }

  async listAlertRules(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const rules = await prisma.alertRule.findMany({
      where: { workspaceId },
      include: { _count: { select: { incidents: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return { rules };
  }

  async createAlertRule(
    userId: string,
    workspaceId: string,
    dto: {
      name?: unknown;
      conditionType?: unknown;
      threshold?: unknown;
      resourceId?: unknown;
      evaluationIntervalSec?: unknown;
      sustainedSeconds?: unknown;
      cooldownSeconds?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const count = await prisma.alertRule.count({ where: { workspaceId } });
    if (count >= TELEMETRY_RETENTION_DEFAULTS.maxAlertRulesPerWorkspace) {
      throw new ConflictException(`Workspace alert rule limit (${TELEMETRY_RETENTION_DEFAULTS.maxAlertRulesPerWorkspace}) reached.`);
    }

    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    const validConditions = [
      'CONTAINER_UNHEALTHY',
      'CONTAINER_MEMORY_HIGH',
      'DATABASE_CONNECTIONS_HIGH',
      'STORAGE_QUOTA_HIGH',
      'QUEUE_FAILED_HIGH',
      'SCHEDULE_FAILED',
      'PIPELINE_FAILED',
      'MONITORING_UNAVAILABLE',
    ] as const;
    const conditionType =
      typeof dto.conditionType === 'string' &&
      (validConditions as readonly string[]).includes(dto.conditionType)
        ? (dto.conditionType as (typeof validConditions)[number])
        : null;
    if (!name || !conditionType) {
      throw new BadRequestException('Valid name and conditionType are required');
    }

    const threshold = Number(dto.threshold ?? 80);
    if (!Number.isFinite(threshold) || threshold < 0) {
      throw new BadRequestException('threshold must be a non-negative number');
    }

    const resourceId = typeof dto.resourceId === 'string' && dto.resourceId.trim() ? dto.resourceId.trim() : null;
    if (resourceId) {
      const r = await prisma.resource.findFirst({ where: { id: resourceId, workspaceId } });
      if (!r) throw new NotFoundException('Target resource not found in workspace');
    }

    const rule = await prisma.alertRule.create({
      data: {
        workspaceId,
        resourceId,
        name,
        conditionType,
        threshold,
        evaluationIntervalSec: Math.max(15, Math.min(3600, Number(dto.evaluationIntervalSec ?? 60) || 60)),
        sustainedSeconds: Math.max(0, Math.min(3600, Number(dto.sustainedSeconds ?? 60) || 60)),
        cooldownSeconds: Math.max(30, Math.min(86400, Number(dto.cooldownSeconds ?? 300) || 300)),
        createdByUserId: userId,
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'alert_rule.created',
      targetType: 'alert_rule',
      targetId: rule.id,
      metadata: { name, conditionType, threshold },
    });

    return rule;
  }

  async updateAlertRule(
    userId: string,
    workspaceId: string,
    ruleId: string,
    dto: { enabled?: unknown; threshold?: unknown; name?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.alertRule.findFirst({ where: { id: ruleId, workspaceId } });
    if (!existing) throw new NotFoundException('Alert rule not found');

    return prisma.alertRule.update({
      where: { id: existing.id },
      data: {
        ...(typeof dto.enabled === 'boolean' ? { enabled: dto.enabled } : {}),
        ...(typeof dto.name === 'string' && dto.name.trim() ? { name: dto.name.trim() } : {}),
        ...(dto.threshold !== undefined && Number.isFinite(Number(dto.threshold))
          ? { threshold: Number(dto.threshold) }
          : {}),
      },
    });
  }

  async deleteAlertRule(userId: string, workspaceId: string, ruleId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.alertRule.findFirst({ where: { id: ruleId, workspaceId } });
    if (!existing) throw new NotFoundException('Alert rule not found');
    await prisma.alertRule.delete({ where: { id: existing.id } });
    return { deleted: true, ruleId: existing.id };
  }

  async listIncidents(userId: string, workspaceId: string, status?: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const incidents = await prisma.alertIncident.findMany({
      where: {
        workspaceId,
        ...(status && ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(status)
          ? { status: status as 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' }
          : {}),
      },
      include: {
        rule: { select: { id: true, name: true, conditionType: true, threshold: true } },
        deliveries: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { openedAt: 'desc' },
      take: 100,
    });
    return { incidents };
  }

  async acknowledgeIncident(userId: string, workspaceId: string, incidentId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const inc = await prisma.alertIncident.findFirst({ where: { id: incidentId, workspaceId } });
    if (!inc) throw new NotFoundException('Alert incident not found');
    if (inc.status === 'RESOLVED') {
      throw new ConflictException('Resolved incident cannot be acknowledged');
    }
    return prisma.alertIncident.update({
      where: { id: inc.id },
      data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedByUserId: userId },
      include: { deliveries: true },
    });
  }

  async resolveIncident(userId: string, workspaceId: string, incidentId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const inc = await prisma.alertIncident.findFirst({ where: { id: incidentId, workspaceId } });
    if (!inc) throw new NotFoundException('Alert incident not found');
    return prisma.alertIncident.update({
      where: { id: inc.id },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
      include: { deliveries: true },
    });
  }

  async updateSettings(
    userId: string,
    workspaceId: string,
    dto: { samplingIntervalSec?: unknown; retentionHours?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const samplingIntervalSec = Math.max(
      15,
      Math.min(3600, Number(dto.samplingIntervalSec ?? TELEMETRY_RETENTION_DEFAULTS.samplingIntervalSec) || 60),
    );
    const retentionHours = Math.max(
      1,
      Math.min(168, Number(dto.retentionHours ?? TELEMETRY_RETENTION_DEFAULTS.retentionHours) || 24),
    );
    return prisma.telemetryWorkspaceConfig.upsert({
      where: { workspaceId },
      update: { samplingIntervalSec, retentionHours },
      create: { workspaceId, samplingIntervalSec, retentionHours },
    });
  }
}
