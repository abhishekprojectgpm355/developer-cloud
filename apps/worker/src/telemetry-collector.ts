import { VerifiedPrismaClient } from '@cloud/database';
import {
  PostgresProviderAdapter,
  sanitizeLogMessage,
  TELEMETRY_RETENTION_DEFAULTS,
} from '@cloud/provisioning';
import type IORedis from 'ioredis';

interface MetricSampleInput {
  workspaceId: string;
  projectId: string | null;
  environmentId: string | null;
  resourceId: string;
  resourceType: string;
  metricKey: string;
  value: number;
  unit: string;
  source: string;
  isUnavailable?: boolean;
  windowKey: string;
  collectedAt: Date;
}

interface HealthSampleInput {
  workspaceId: string;
  projectId: string | null;
  environmentId: string | null;
  resourceId: string;
  resourceType: string;
  state: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' | 'STOPPED' | 'STALE' | 'UNAVAILABLE';
  reason: string | null;
  latencyMs: number | null;
  source: string;
  checkedAt: Date;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms (${label})`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function runBounded<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (idx < items.length) {
      const current = items[idx++]!;
      await fn(current);
    }
  });
  await Promise.all(workers);
}

export class TelemetryCollector {
  private readonly pgProvider = new PostgresProviderAdapter();
  private readonly runtimeAgentUrl = (process.env.RUNTIME_AGENT_URL ?? 'http://127.0.0.1:4010').replace(/\/$/, '');
  private readonly runtimeAgentToken = process.env.RUNTIME_AGENT_TOKEN ?? '';

  constructor(
    private readonly db: VerifiedPrismaClient,
    private readonly redis?: IORedis,
    private readonly intervalSeconds = Number(process.env.TELEMETRY_INTERVAL_SECONDS ?? 60),
  ) {}

  private async fetchRuntimeAgent<T>(path: string): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.runtimeAgentToken) {
      headers['authorization'] = `Bearer ${this.runtimeAgentToken}`;
    }
    const res = await withTimeout(
      fetch(`${this.runtimeAgentUrl}${path}`, { headers }),
      3500,
      `runtime-agent ${path}`,
    );
    if (!res.ok) {
      throw new Error(`Runtime Agent returned ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async collectSweep(now = new Date()): Promise<{
    status: 'SUCCEEDED' | 'SKIPPED_LOCKED';
    metricsCount: number;
    healthCount: number;
    logsCount: number;
    alertsEvaluated: number;
  }> {
    const intervalMs = Math.max(15, this.intervalSeconds) * 1000;
    const windowKey = `w_${Math.floor(now.getTime() / intervalMs)}`;

    if (this.redis) {
      const lock = await this.redis.set(
        `telemetry:sweep:lock:${windowKey}`,
        '1',
        'EX',
        Math.max(20, this.intervalSeconds - 5),
        'NX',
      );
      if (lock !== 'OK') {
        return { status: 'SKIPPED_LOCKED', metricsCount: 0, healthCount: 0, logsCount: 0, alertsEvaluated: 0 };
      }
    }

    const resources = await this.db.resource.findMany({
      where: { status: { in: ['READY', 'FAILED'] }, isSimulation: false },
      include: {
        allocation: true,
        databaseInstance: {
          include: { backups: { orderBy: { createdAt: 'desc' }, take: 1 } },
        },
        storageBucket: {
          include: { _count: { select: { shareLinks: true } } },
        },
        authInstance: true,
        staticSite: {
          include: {
            deployments: { where: { status: 'READY' }, orderBy: { versionNumber: 'desc' }, take: 1 },
            domains: true,
          },
        },
        containerApplication: {
          include: { deployments: { orderBy: { versionNumber: 'desc' }, take: 1 } },
        },
        cacheInstance: true,
        messageQueue: true,
        scheduledJob: {
          include: { runs: { orderBy: { startedAt: 'desc' }, take: 5 } },
        },
      },
    });

    const metrics: MetricSampleInput[] = [];
    const healths: HealthSampleInput[] = [];
    const workspaceIds = new Set<string>();

    await runBounded(resources, 4, async (res) => {
      workspaceIds.add(res.workspaceId);
      const healthBase = {
        workspaceId: res.workspaceId,
        projectId: res.projectId,
        environmentId: res.environmentId,
        resourceId: res.id,
        resourceType: res.type,
      };
      const base = {
        ...healthBase,
        windowKey,
        collectedAt: now,
      };

      const started = Date.now();
      try {
        if (res.type === 'POSTGRESQL' && res.databaseInstance) {
          const info = await withTimeout(
            this.pgProvider.inspectDatabaseTelemetry(res.databaseInstance.physicalDatabase),
            4000,
            `pg ${res.id}`,
          );
          const latencyMs = Date.now() - started;
          if (!info.exists) {
            healths.push({ ...healthBase, state: 'UNAVAILABLE', reason: 'Database not found on host', latencyMs, source: 'postgres_catalog', checkedAt: now });
            metrics.push({ ...base, metricKey: 'pg.size_bytes', value: 0, unit: 'bytes', source: 'postgres_catalog', isUnavailable: true });
            return;
          }
          const maxConn = info.maxConnections || 20;
          const utilPct = maxConn > 0 ? Math.round((info.activeConnections / maxConn) * 10000) / 100 : 0;
          metrics.push(
            { ...base, metricKey: 'pg.size_bytes', value: info.sizeBytes, unit: 'bytes', source: 'postgres_catalog' },
            { ...base, metricKey: 'pg.active_connections', value: info.activeConnections, unit: 'connections', source: 'postgres_catalog' },
            { ...base, metricKey: 'pg.max_connections', value: maxConn, unit: 'connections', source: 'postgres_catalog' },
            { ...base, metricKey: 'pg.connection_utilization_pct', value: utilPct, unit: 'percent', source: 'postgres_catalog' },
            { ...base, metricKey: 'pg.xact_commit', value: info.xactCommit, unit: 'count', source: 'postgres_catalog' },
          );
          if (info.cacheHitRatioPct !== null) {
            metrics.push({ ...base, metricKey: 'pg.cache_hit_ratio_pct', value: info.cacheHitRatioPct, unit: 'percent', source: 'postgres_catalog' });
          }
          await this.db.databaseInstance.update({
            where: { id: res.databaseInstance.id },
            data: {
              observedSizeBytes: BigInt(info.sizeBytes),
              activeConnections: info.activeConnections,
              lastMeasuredAt: now,
            },
          }).catch(() => {});
          healths.push({
            ...healthBase,
            state: utilPct >= 85 ? 'DEGRADED' : 'HEALTHY',
            reason: utilPct >= 85 ? `Connection utilization ${utilPct}%` : 'Database accepting connections',
            latencyMs,
            source: 'postgres_catalog',
            checkedAt: now,
          });
        } else if (res.type === 'OBJECT_STORAGE' && res.storageBucket) {
          const logicalBytes = Number(res.storageBucket.usedBytes);
          const reservedMb = res.allocation?.storageMb ?? 1024;
          const reservedBytes = reservedMb * 1024 * 1024;
          const quotaPct = reservedBytes > 0 ? Math.round((logicalBytes / reservedBytes) * 10000) / 100 : 0;
          metrics.push(
            { ...base, metricKey: 'storage.logical_bytes', value: logicalBytes, unit: 'bytes', source: 'seaweedfs_accounting' },
            { ...base, metricKey: 'storage.object_count', value: res.storageBucket.objectCount, unit: 'objects', source: 'seaweedfs_accounting' },
            { ...base, metricKey: 'storage.reserved_bytes', value: reservedBytes, unit: 'bytes', source: 'seaweedfs_accounting' },
            { ...base, metricKey: 'storage.quota_utilization_pct', value: quotaPct, unit: 'percent', source: 'seaweedfs_accounting' },
            { ...base, metricKey: 'storage.active_share_links', value: res.storageBucket._count.shareLinks, unit: 'links', source: 'seaweedfs_accounting' },
          );
          healths.push({
            ...healthBase,
            state: quotaPct >= 90 ? 'DEGRADED' : 'HEALTHY',
            reason: quotaPct >= 90 ? `Storage quota at ${quotaPct}%` : 'Bucket accounting healthy',
            latencyMs: Date.now() - started,
            source: 'seaweedfs_accounting',
            checkedAt: now,
          });
        } else if (res.type === 'APP_AUTH' && res.authInstance) {
          const realmReady = res.status === 'READY';
          metrics.push({ ...base, metricKey: 'auth.realm_available', value: realmReady ? 1 : 0, unit: 'boolean', source: 'keycloak_control_plane' });
          healths.push({
            ...healthBase,
            state: realmReady ? 'HEALTHY' : 'DEGRADED',
            reason: realmReady ? `Realm ${res.authInstance.realmName} ready` : `Resource status ${res.status}`,
            latencyMs: Date.now() - started,
            source: 'keycloak_control_plane',
            checkedAt: now,
          });
        } else if (res.type === 'STATIC_SITE' && res.staticSite) {
          const activeDep = res.staticSite.deployments[0];
          metrics.push(
            { ...base, metricKey: 'static.retained_bytes', value: Number(res.staticSite.retainedBytes), unit: 'bytes', source: 'caddy_static_hosting' },
            { ...base, metricKey: 'static.active_version', value: activeDep?.versionNumber ?? 0, unit: 'version', source: 'caddy_static_hosting' },
            { ...base, metricKey: 'static.verified_domains', value: res.staticSite.domains.filter((d) => d.status === 'ACTIVE').length, unit: 'domains', source: 'caddy_static_hosting' },
          );
          healths.push({
            ...healthBase,
            state: activeDep ? 'HEALTHY' : 'DEGRADED',
            reason: activeDep ? `Active deployment v${activeDep.versionNumber}` : 'No active deployment published',
            latencyMs: Date.now() - started,
            source: 'caddy_static_hosting',
            checkedAt: now,
          });
        } else if (res.type === 'CONTAINER_APP' && res.containerApplication) {
          const cApp = res.containerApplication;
          const activeContainerName = cApp.deployments[0]?.containerName ?? null;
          if (!activeContainerName) {
            healths.push({ ...healthBase, state: 'STOPPED', reason: 'No container instance provisioned', latencyMs: null, source: 'runtime_agent', checkedAt: now });
            return;
          }
          const [inspectRes, statsRes] = await Promise.all([
            this.fetchRuntimeAgent<{ container?: { running?: boolean; status?: string; restartCount?: number } }>(
              `/v1/containers/${encodeURIComponent(activeContainerName)}?resourceId=${encodeURIComponent(res.id)}`,
            ),
            this.fetchRuntimeAgent<{ stats?: { cpuPercent?: number; memoryUsageBytes?: number; memoryLimitBytes?: number } }>(
              `/v1/containers/${encodeURIComponent(activeContainerName)}/stats?resourceId=${encodeURIComponent(res.id)}`,
            ).catch(() => ({ stats: undefined })),
          ]);
          const latencyMs = Date.now() - started;
          const c = inspectRes.container;
          const isRunning = Boolean(c?.running || c?.status === 'running');
          const st = c?.status ?? 'unknown';
          const memBytes = statsRes.stats?.memoryUsageBytes ?? 0;
          const memLimit = statsRes.stats?.memoryLimitBytes ?? cApp.memoryMbLimit * 1024 * 1024;
          const memUtilPct = memLimit > 0 ? Math.round((memBytes / memLimit) * 10000) / 100 : 0;
          const cpuPct = statsRes.stats?.cpuPercent ?? 0;

          if (isRunning) {
            metrics.push(
              { ...base, metricKey: 'container.cpu_percent', value: cpuPct, unit: 'percent', source: 'runtime_agent' },
              { ...base, metricKey: 'container.memory_bytes', value: memBytes, unit: 'bytes', source: 'runtime_agent' },
              { ...base, metricKey: 'container.memory_limit_bytes', value: memLimit, unit: 'bytes', source: 'runtime_agent' },
              { ...base, metricKey: 'container.memory_utilization_pct', value: memUtilPct, unit: 'percent', source: 'runtime_agent' },
              { ...base, metricKey: 'container.restart_count', value: c?.restartCount ?? 0, unit: 'count', source: 'runtime_agent' },
            );
          } else {
            metrics.push(
              { ...base, metricKey: 'container.cpu_percent', value: 0, unit: 'percent', source: 'runtime_agent', isUnavailable: true },
              { ...base, metricKey: 'container.memory_bytes', value: 0, unit: 'bytes', source: 'runtime_agent', isUnavailable: true },
            );
          }

          const healthState =
            !isRunning
              ? 'STOPPED'
              : memUtilPct >= 90
                ? 'DEGRADED'
                : 'HEALTHY';
          healths.push({
            ...healthBase,
            state: healthState,
            reason: `Container ${st} (mem=${memUtilPct}%, cpu=${cpuPct}%)`,
            latencyMs,
            source: 'runtime_agent',
            checkedAt: now,
          });
        } else if (res.type === 'CACHE_INSTANCE' && res.cacheInstance) {
          const [agg, expiredCount] = await Promise.all([
            this.db.cacheEntry.aggregate({
              where: { cacheId: res.cacheInstance.id },
              _sum: { sizeBytes: true },
              _count: true,
            }),
            this.db.cacheEntry.count({
              where: { cacheId: res.cacheInstance.id, expiresAt: { lt: now } },
            }),
          ]);
          const logicalBytes = Number(agg._sum?.sizeBytes ?? 0);
          const keyCount = typeof agg._count === 'number' ? agg._count : 0;
          metrics.push(
            { ...base, metricKey: 'cache.logical_bytes', value: logicalBytes, unit: 'bytes', source: 'postgres_logical_cache' },
            { ...base, metricKey: 'cache.key_count', value: keyCount, unit: 'keys', source: 'postgres_logical_cache' },
            { ...base, metricKey: 'cache.hits', value: Number(res.cacheInstance.hitCount), unit: 'count', source: 'postgres_logical_cache' },
            { ...base, metricKey: 'cache.misses', value: Number(res.cacheInstance.missCount), unit: 'count', source: 'postgres_logical_cache' },
            { ...base, metricKey: 'cache.evictions', value: Number(res.cacheInstance.evictedCount) + expiredCount, unit: 'count', source: 'postgres_logical_cache' },
          );
          healths.push({
            ...healthBase,
            state: 'HEALTHY',
            reason: `Logical PostgreSQL cache (${keyCount} keys)`,
            latencyMs: Date.now() - started,
            source: 'postgres_logical_cache',
            checkedAt: now,
          });
        } else if (res.type === 'MESSAGE_QUEUE' && res.messageQueue) {
          const groups = await this.db.queueJob.groupBy({
            by: ['status'],
            where: { queueId: res.messageQueue.id },
            _count: { _all: true },
          });
          const counts = new Map(groups.map((g) => [g.status, g._count._all]));
          const failed = counts.get('FAILED') ?? 0;
          metrics.push(
            { ...base, metricKey: 'queue.waiting_jobs', value: counts.get('WAITING') ?? 0, unit: 'jobs', source: 'postgres_queue' },
            { ...base, metricKey: 'queue.active_jobs', value: counts.get('ACTIVE') ?? 0, unit: 'jobs', source: 'postgres_queue' },
            { ...base, metricKey: 'queue.delayed_jobs', value: counts.get('DELAYED') ?? 0, unit: 'jobs', source: 'postgres_queue' },
            { ...base, metricKey: 'queue.completed_jobs', value: counts.get('COMPLETED') ?? 0, unit: 'jobs', source: 'postgres_queue' },
            { ...base, metricKey: 'queue.failed_jobs', value: failed, unit: 'jobs', source: 'postgres_queue' },
          );
          healths.push({
            ...healthBase,
            state: failed > 0 ? 'DEGRADED' : 'HEALTHY',
            reason: failed > 0 ? `${failed} failed job(s) in queue` : 'Queue healthy',
            latencyMs: Date.now() - started,
            source: 'postgres_queue',
            checkedAt: now,
          });
        } else if (res.type === 'SCHEDULED_JOB' && res.scheduledJob) {
          const sj = res.scheduledJob;
          const latest = sj.runs[0];
          const [succCount, failCount] = await Promise.all([
            this.db.scheduledJobRun.count({ where: { scheduleId: sj.id, status: 'SUCCEEDED' } }),
            this.db.scheduledJobRun.count({ where: { scheduleId: sj.id, status: 'FAILED' } }),
          ]);
          metrics.push(
            { ...base, metricKey: 'schedule.enabled', value: sj.enabled ? 1 : 0, unit: 'boolean', source: 'worker_scheduler' },
            { ...base, metricKey: 'schedule.last_duration_ms', value: latest?.durationMs ?? 0, unit: 'ms', source: 'worker_scheduler' },
            { ...base, metricKey: 'schedule.success_runs', value: succCount, unit: 'runs', source: 'worker_scheduler' },
            { ...base, metricKey: 'schedule.failed_runs', value: failCount, unit: 'runs', source: 'worker_scheduler' },
          );
          healths.push({
            ...healthBase,
            state: !sj.enabled ? 'STOPPED' : sj.lastStatus === 'FAILED' ? 'DEGRADED' : 'HEALTHY',
            reason: !sj.enabled ? 'Schedule disabled' : `Last status: ${sj.lastStatus ?? 'PENDING'}`,
            latencyMs: Date.now() - started,
            source: 'worker_scheduler',
            checkedAt: now,
          });
        }
      } catch (err) {
        healths.push({
          ...healthBase,
          state: 'UNAVAILABLE',
          reason: err instanceof Error ? err.message : 'Telemetry probe failed',
          latencyMs: Date.now() - started,
          source: 'worker_telemetry',
          checkedAt: now,
        });
      }
    });

    if (metrics.length > 0) {
      await this.db.resourceMetricSample.createMany({ data: metrics, skipDuplicates: true });
    }
    if (healths.length > 0) {
      await this.db.resourceHealthSample.createMany({ data: healths });
    }

    const logsCount = await this.ingestRecentOperationalLogs(now);
    const alertsEvaluated = await this.evaluateAlertRules(now);

    for (const wsId of workspaceIds) {
      await this.db.telemetryWorkspaceConfig.upsert({
        where: { workspaceId: wsId },
        update: { lastCollectionAt: now, lastCollectionStatus: 'SUCCEEDED' },
        create: { workspaceId: wsId, lastCollectionAt: now, lastCollectionStatus: 'SUCCEEDED' },
      });
    }

    await this.runRetentionCleanup(now);

    return {
      status: 'SUCCEEDED',
      metricsCount: metrics.length,
      healthCount: healths.length,
      logsCount,
      alertsEvaluated,
    };
  }

  private async ingestRecentOperationalLogs(now: Date): Promise<number> {
    const since = new Date(now.getTime() - Math.max(60, this.intervalSeconds) * 2000);
    const entries: Array<{
      workspaceId: string;
      projectId: string | null;
      environmentId: string | null;
      resourceId: string | null;
      serviceType: string;
      severity: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
      source: string;
      message: string;
      redacted: boolean;
      sizeBytes: number;
      occurredAt: Date;
    }> = [];

    const [failedOps, recentScheduleRuns, recentPipelineStages] = await Promise.all([
      this.db.resourceOperation.findMany({
        where: { status: 'FAILED', updatedAt: { gte: since } },
        take: 25,
      }),
      this.db.scheduledJobRun.findMany({
        where: { startedAt: { gte: since } },
        include: { schedule: { select: { resourceId: true, name: true } } },
        take: 25,
      }),
      this.db.pipelineStage.findMany({
        where: { finishedAt: { gte: since } },
        include: { pipelineRun: { select: { projectId: true, environmentId: true, applicationId: true, runNumber: true } } },
        take: 30,
      }),
    ]);

    // Bounded container logs from Runtime Agent for running containers (tail=8)
    const runningContainers = await this.db.containerDeployment.findMany({
      where: { status: 'READY', containerName: { not: null } },
      include: {
        application: {
          select: {
            resourceId: true,
            resource: { select: { projectId: true, environmentId: true, name: true } },
          },
        },
      },
      take: 10,
    });
    for (const dep of runningContainers) {
      if (!dep.containerName) continue;
      try {
        const res = await this.fetchRuntimeAgent<{ lines?: string[] }>(
          `/v1/containers/${encodeURIComponent(dep.containerName)}/logs?resourceId=${encodeURIComponent(dep.application.resourceId)}&tail=8`,
        );
        const lines = (res.lines ?? []).slice(-8);
        if (lines.length > 0) {
          const joined = lines.join(' | ');
          const s = sanitizeLogMessage(`[${dep.application.resource.name}] ${joined}`);
          entries.push({
            workspaceId: dep.workspaceId,
            projectId: dep.application.resource.projectId,
            environmentId: dep.application.resource.environmentId,
            resourceId: dep.application.resourceId,
            serviceType: 'CONTAINER_APP',
            severity: 'INFO',
            source: `container_logs:${dep.id}:${Math.floor(now.getTime() / 60000)}`,
            message: s.sanitized,
            redacted: s.redacted,
            sizeBytes: s.sizeBytes,
            occurredAt: now,
          });
        }
      } catch {
        // Isolate container log collection errors
      }
    }

    for (const op of failedOps) {
      const s = sanitizeLogMessage(`Operation ${op.type} failed: ${op.errorCode ?? 'ERR'} ${op.errorMessage ?? ''}`);
      entries.push({
        workspaceId: op.workspaceId,
        projectId: null,
        environmentId: null,
        resourceId: op.resourceId,
        serviceType: 'RESOURCE_OPERATION',
        severity: 'ERROR',
        source: `operation:${op.id}`,
        message: s.sanitized,
        redacted: s.redacted,
        sizeBytes: s.sizeBytes,
        occurredAt: op.updatedAt,
      });
    }

    for (const sr of recentScheduleRuns) {
      const s = sanitizeLogMessage(
        `Schedule "${sr.schedule.name}" ${sr.status}${sr.durationMs ? ` (${sr.durationMs}ms)` : ''}${sr.errorMessage ? `: ${sr.errorMessage}` : ''}`,
      );
      entries.push({
        workspaceId: sr.workspaceId,
        projectId: null,
        environmentId: null,
        resourceId: sr.schedule.resourceId,
        serviceType: 'SCHEDULED_JOB',
        severity: sr.status === 'FAILED' ? 'ERROR' : 'INFO',
        source: `schedule_run:${sr.id}`,
        message: s.sanitized,
        redacted: s.redacted,
        sizeBytes: s.sizeBytes,
        occurredAt: sr.startedAt,
      });
    }

    for (const st of recentPipelineStages) {
      const s = sanitizeLogMessage(
        `Pipeline Run #${st.pipelineRun.runNumber} [${st.stageKey}] ${st.status}: ${st.logOutput}`,
      );
      entries.push({
        workspaceId: st.workspaceId,
        projectId: st.pipelineRun.projectId,
        environmentId: st.pipelineRun.environmentId,
        resourceId: st.pipelineRun.applicationId,
        serviceType: 'PIPELINE',
        severity: st.status === 'FAILED' || st.status === 'BLOCKED' ? 'ERROR' : 'INFO',
        source: `pipeline_stage:${st.id}`,
        message: s.sanitized,
        redacted: s.redacted,
        sizeBytes: s.sizeBytes,
        occurredAt: st.finishedAt ?? st.createdAt,
      });
    }

    if (entries.length === 0) return 0;

    // Avoid duplicate insertion by checking existing sources in window
    const sources = entries.map((e) => e.source);
    const existing = await this.db.operationalLogEntry.findMany({
      where: { source: { in: sources }, occurredAt: { gte: since } },
      select: { source: true },
    });
    const existingSet = new Set(existing.map((e) => e.source));
    const toInsert = entries.filter((e) => !existingSet.has(e.source));
    if (toInsert.length > 0) {
      await this.db.operationalLogEntry.createMany({ data: toInsert });
    }
    return toInsert.length;
  }

  async evaluateAlertRules(now = new Date()): Promise<number> {
    const rules = await this.db.alertRule.findMany({ where: { enabled: true } });
    for (const rule of rules) {
      const dedupKey = `${rule.id}:${rule.resourceId ?? 'workspace'}`;
      let breached = false;
      let skipEvaluation = false;
      let observedValue: number | null = null;
      let summary = '';

      if (rule.conditionType === 'CONTAINER_UNHEALTHY' || rule.conditionType === 'MONITORING_UNAVAILABLE') {
        const latestHealth = await this.db.resourceHealthSample.findFirst({
          where: {
            workspaceId: rule.workspaceId,
            ...(rule.resourceId ? { resourceId: rule.resourceId } : {}),
          },
          orderBy: { checkedAt: 'desc' },
        });
        if (!latestHealth) {
          skipEvaluation = true;
        } else if (rule.conditionType === 'CONTAINER_UNHEALTHY') {
          breached = latestHealth.state === 'UNHEALTHY';
          summary = `Container health state is ${latestHealth.state}: ${latestHealth.reason ?? ''}`;
        } else {
          breached = latestHealth.state === 'UNAVAILABLE' || latestHealth.state === 'STALE';
          summary = `Monitoring state is ${latestHealth.state}: ${latestHealth.reason ?? ''}`;
        }
      } else if (
        rule.conditionType === 'CONTAINER_MEMORY_HIGH' ||
        rule.conditionType === 'DATABASE_CONNECTIONS_HIGH' ||
        rule.conditionType === 'STORAGE_QUOTA_HIGH' ||
        rule.conditionType === 'QUEUE_FAILED_HIGH'
      ) {
        const metricKeyMap: Record<string, string> = {
          CONTAINER_MEMORY_HIGH: 'container.memory_utilization_pct',
          DATABASE_CONNECTIONS_HIGH: 'pg.connection_utilization_pct',
          STORAGE_QUOTA_HIGH: 'storage.quota_utilization_pct',
          QUEUE_FAILED_HIGH: 'queue.failed_jobs',
        };
        const metricKey = metricKeyMap[rule.conditionType]!;
        const sample = await this.db.resourceMetricSample.findFirst({
          where: {
            workspaceId: rule.workspaceId,
            metricKey,
            ...(rule.resourceId ? { resourceId: rule.resourceId } : {}),
          },
          orderBy: { collectedAt: 'desc' },
        });
        // Never trigger threshold alerts from missing or unavailable samples
        if (!sample || sample.isUnavailable) {
          skipEvaluation = true;
        } else {
          observedValue = sample.value;
          breached = sample.value >= rule.threshold;
          summary = `${metricKey} observed ${sample.value} >= threshold ${rule.threshold}`;
        }
      } else if (rule.conditionType === 'SCHEDULE_FAILED') {
        const recentFail = await this.db.scheduledJobRun.findFirst({
          where: {
            workspaceId: rule.workspaceId,
            status: 'FAILED',
            startedAt: { gte: new Date(now.getTime() - rule.evaluationIntervalSec * 2000) },
          },
          orderBy: { startedAt: 'desc' },
        });
        breached = Boolean(recentFail);
        summary = recentFail ? `Scheduled job execution failed (${recentFail.errorMessage ?? 'error'})` : '';
      } else if (rule.conditionType === 'PIPELINE_FAILED') {
        const recentFail = await this.db.pipelineRun.findFirst({
          where: {
            workspaceId: rule.workspaceId,
            status: 'FAILED',
            finishedAt: { gte: new Date(now.getTime() - rule.evaluationIntervalSec * 2000) },
          },
          orderBy: { finishedAt: 'desc' },
        });
        breached = Boolean(recentFail);
        summary = recentFail ? `Pipeline run #${recentFail.runNumber} failed` : '';
      }

      await this.db.alertRule.update({
        where: { id: rule.id },
        data: { lastEvaluatedAt: now },
      });

      if (skipEvaluation) continue;

      const activeIncident = await this.db.alertIncident.findFirst({
        where: {
          workspaceId: rule.workspaceId,
          dedupKey,
          status: { in: ['OPEN', 'ACKNOWLEDGED'] },
        },
      });

      if (breached && !activeIncident) {
        const cooldownOk =
          !rule.lastTriggeredAt ||
          now.getTime() - rule.lastTriggeredAt.getTime() >= rule.cooldownSeconds * 1000;
        if (cooldownOk) {
          const incident = await this.db.alertIncident.create({
            data: {
              workspaceId: rule.workspaceId,
              ruleId: rule.id,
              resourceId: rule.resourceId,
              dedupKey,
              status: 'OPEN',
              conditionType: rule.conditionType,
              summary,
              observedValue,
              thresholdValue: rule.threshold,
              openedAt: now,
              lastEvaluatedAt: now,
            },
          });
          await this.db.alertDelivery.createMany({
            data: [
              {
                workspaceId: rule.workspaceId,
                incidentId: incident.id,
                channel: 'IN_DASHBOARD',
                status: 'DELIVERED',
                detail: 'Recorded in Developer Cloud Observability Dashboard',
              },
              {
                workspaceId: rule.workspaceId,
                incidentId: incident.id,
                channel: 'EMAIL',
                status: 'DISABLED',
                detail: 'SMTP not configured in local release',
              },
              {
                workspaceId: rule.workspaceId,
                incidentId: incident.id,
                channel: 'WEBHOOK',
                status: 'DISABLED',
                detail: 'Outbound webhook delivery disabled until isolated egress proxy is configured',
              },
            ],
          });
          await this.db.alertRule.update({
            where: { id: rule.id },
            data: { lastTriggeredAt: now },
          });
        }
      } else if (!breached && activeIncident) {
        await this.db.alertIncident.update({
          where: { id: activeIncident.id },
          data: { status: 'RESOLVED', resolvedAt: now, lastEvaluatedAt: now },
        });
      } else if (activeIncident) {
        await this.db.alertIncident.update({
          where: { id: activeIncident.id },
          data: { observedValue, lastEvaluatedAt: now },
        });
      }
    }
    return rules.length;
  }

  async runRetentionCleanup(now = new Date()): Promise<{
    deletedMetrics: number;
    deletedHealths: number;
    deletedLogs: number;
  }> {
    const cutoff = new Date(now.getTime() - TELEMETRY_RETENTION_DEFAULTS.retentionHours * 3600 * 1000);
    const batch = TELEMETRY_RETENTION_DEFAULTS.cleanupBatchSize;

    const [oldMetrics, oldHealths, oldLogs] = await Promise.all([
      this.db.resourceMetricSample.findMany({ where: { collectedAt: { lt: cutoff } }, select: { id: true }, take: batch }),
      this.db.resourceHealthSample.findMany({ where: { checkedAt: { lt: cutoff } }, select: { id: true }, take: batch }),
      this.db.operationalLogEntry.findMany({ where: { occurredAt: { lt: cutoff } }, select: { id: true }, take: batch }),
    ]);

    const [dm, dh, dl] = await Promise.all([
      oldMetrics.length > 0 ? this.db.resourceMetricSample.deleteMany({ where: { id: { in: oldMetrics.map((x) => x.id) } } }) : { count: 0 },
      oldHealths.length > 0 ? this.db.resourceHealthSample.deleteMany({ where: { id: { in: oldHealths.map((x) => x.id) } } }) : { count: 0 },
      oldLogs.length > 0 ? this.db.operationalLogEntry.deleteMany({ where: { id: { in: oldLogs.map((x) => x.id) } } }) : { count: 0 },
    ]);

    return { deletedMetrics: dm.count, deletedHealths: dh.count, deletedLogs: dl.count };
  }
}
