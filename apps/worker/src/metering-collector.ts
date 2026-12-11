import { VerifiedPrismaClient } from '@cloud/database';
import {
  getMetricDefinition,
  getUtcBillingPeriod,
  PostgresProviderAdapter,
  ProvisionableResourceType,
} from '@cloud/provisioning';
import type IORedis from 'ioredis';

export interface MeteringRunSummary {
  windowKey: string;
  windowStart: Date;
  windowEnd: Date;
  collectedCount: number;
  unavailableCount: number;
  status: 'SUCCEEDED' | 'PARTIAL' | 'SKIPPED_LOCKED';
}

interface ObservationInput {
  workspaceId: string;
  resourceId: string | null;
  resourceType: ProvisionableResourceType;
  metricId: string;
  quantity: bigint;
  quality: 'OBSERVED' | 'ESTIMATED' | 'UNAVAILABLE';
  sourceOverride?: string;
  metadata?: Record<string, unknown>;
}

function getUtcDayBounds(date: Date): { periodStart: Date; periodEnd: Date } {
  const periodStart = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0),
  );
  const periodEnd = new Date(periodStart.getTime() + 86_400_000);
  return { periodStart, periodEnd };
}

export class MeteringCollector {
  private readonly pgProvider = new PostgresProviderAdapter();

  constructor(
    private readonly db: VerifiedPrismaClient,
    private readonly redis?: IORedis,
    private readonly intervalSeconds = Number(process.env.METERING_INTERVAL_SECONDS ?? 300),
  ) {}

  getWindowBounds(now: Date = new Date()): { windowStart: Date; windowEnd: Date; windowKey: string } {
    const intervalMs = Math.max(60, this.intervalSeconds) * 1000;
    const floored = Math.floor(now.getTime() / intervalMs) * intervalMs;
    const windowStart = new Date(floored);
    const windowEnd = new Date(floored + intervalMs);
    return { windowStart, windowEnd, windowKey: windowStart.toISOString() };
  }

  async ingestObservation(
    obs: ObservationInput,
    windowStart: Date,
    windowEnd: Date,
    windowKey: string,
  ): Promise<boolean> {
    const def = getMetricDefinition(obs.metricId);
    if (!def) return false;

    const dedupKey = `${windowKey}:${obs.workspaceId}:${obs.resourceId ?? 'ws'}:${obs.metricId}`;
    try {
      await this.db.usageEvent.create({
        data: {
          workspaceId: obs.workspaceId,
          resourceId: obs.resourceId,
          resourceType: obs.resourceType,
          eventType: `METERING_${obs.metricId.toUpperCase()}`,
          metricId: obs.metricId,
          quantity: obs.quantity,
          unit: def.unit,
          observationType: def.observationType,
          quality: obs.quality,
          source: obs.sourceOverride ?? def.source,
          windowStart,
          windowEnd,
          dedupKey,
          metadata: (obs.metadata ?? {}) as never,
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        // Idempotent duplicate window ingestion — do not double-aggregate
        return false;
      }
      throw err;
    }

    const dayBounds = getUtcDayBounds(windowStart);
    const monthBounds = getUtcBillingPeriod(windowStart);

    for (const [periodType, bounds] of [
      ['DAILY', dayBounds],
      ['MONTHLY', monthBounds],
    ] as const) {
      await this.upsertAggregate({
        workspaceId: obs.workspaceId,
        resourceId: obs.resourceId,
        resourceType: obs.resourceType,
        metricId: obs.metricId,
        periodType,
        periodStart: bounds.periodStart,
        periodEnd: bounds.periodEnd,
        unit: def.unit,
        aggregationMethod: def.aggregationMethod,
        quantity: obs.quantity,
        quality: obs.quality,
        observedAt: windowEnd,
      });
    }
    return true;
  }

  private async upsertAggregate(params: {
    workspaceId: string;
    resourceId: string | null;
    resourceType: ProvisionableResourceType;
    metricId: string;
    periodType: 'DAILY' | 'MONTHLY';
    periodStart: Date;
    periodEnd: Date;
    unit: string;
    aggregationMethod: string;
    quantity: bigint;
    quality: 'OBSERVED' | 'ESTIMATED' | 'UNAVAILABLE';
    observedAt: Date;
  }): Promise<void> {
    const existing = await this.db.usageAggregate.findFirst({
      where: {
        workspaceId: params.workspaceId,
        resourceId: params.resourceId,
        metricId: params.metricId,
        periodType: params.periodType,
        periodStart: params.periodStart,
      },
    });

    if (!existing) {
      await this.db.usageAggregate.create({
        data: {
          workspaceId: params.workspaceId,
          resourceId: params.resourceId,
          resourceType: params.resourceType,
          metricId: params.metricId,
          periodType: params.periodType,
          periodStart: params.periodStart,
          periodEnd: params.periodEnd,
          unit: params.unit,
          aggregationMethod: params.aggregationMethod,
          observedTotal: params.quality === 'UNAVAILABLE' ? 0n : params.quantity,
          sampleCount: params.quality === 'UNAVAILABLE' ? 0 : 1,
          missingCount: params.quality === 'UNAVAILABLE' ? 1 : 0,
          quality: params.quality,
          lastObservedAt: params.quality === 'UNAVAILABLE' ? null : params.observedAt,
        },
      });
      return;
    }

    if (params.quality === 'UNAVAILABLE') {
      await this.db.usageAggregate.update({
        where: { id: existing.id },
        data: {
          missingCount: existing.missingCount + 1,
          quality: existing.sampleCount === 0 ? 'UNAVAILABLE' : 'PARTIAL',
        },
      });
      return;
    }

    const nextSamples = existing.sampleCount + 1;
    let nextTotal = existing.observedTotal;
    switch (params.aggregationMethod) {
      case 'SUM':
        nextTotal = existing.observedTotal + params.quantity;
        break;
      case 'MAX':
        nextTotal = params.quantity > existing.observedTotal ? params.quantity : existing.observedTotal;
        break;
      case 'LATEST':
        nextTotal = params.quantity;
        break;
      case 'AVG':
      case 'TIME_WEIGHTED_AVG': {
        // Running integer average over observed samples in this period
        const prevSum = existing.observedTotal * BigInt(existing.sampleCount);
        nextTotal = (prevSum + params.quantity) / BigInt(nextSamples);
        break;
      }
      default:
        nextTotal = params.quantity;
    }

    await this.db.usageAggregate.update({
      where: { id: existing.id },
      data: {
        observedTotal: nextTotal,
        sampleCount: nextSamples,
        quality: existing.missingCount > 0 ? 'PARTIAL' : params.quality,
        lastObservedAt: params.observedAt,
      },
    });
  }

  async collectWindow(now: Date = new Date()): Promise<MeteringRunSummary> {
    const { windowStart, windowEnd, windowKey } = this.getWindowBounds(now);
    const intervalSec = BigInt(Math.max(60, this.intervalSeconds));

    if (this.redis) {
      const lock = await this.redis.set(
        `lock:metering:${windowKey}`,
        '1',
        'EX',
        Math.max(60, this.intervalSeconds - 5),
        'NX',
      );
      if (lock !== 'OK') {
        return {
          windowKey,
          windowStart,
          windowEnd,
          collectedCount: 0,
          unavailableCount: 0,
          status: 'SKIPPED_LOCKED',
        };
      }
    }

    const existingRun = await this.db.meteringRunRecord.findUnique({ where: { windowKey } });
    if (existingRun && existingRun.status === 'SUCCEEDED') {
      return {
        windowKey,
        windowStart,
        windowEnd,
        collectedCount: existingRun.collectedCount,
        unavailableCount: existingRun.unavailableCount,
        status: 'SUCCEEDED',
      };
    }

    await this.db.meteringRunRecord.upsert({
      where: { windowKey },
      create: {
        windowKey,
        windowStart,
        windowEnd,
        status: 'RUNNING',
      },
      update: {
        status: 'RUNNING',
        startedAt: new Date(),
      },
    });

    let collectedCount = 0;
    let unavailableCount = 0;
    const errors: string[] = [];

    const record = async (obs: ObservationInput) => {
      const inserted = await this.ingestObservation(obs, windowStart, windowEnd, windowKey);
      if (inserted) {
        if (obs.quality === 'UNAVAILABLE') unavailableCount += 1;
        else collectedCount += 1;
      }
    };

    try {
      // 1. Object Storage
      const buckets = await this.db.storageBucket.findMany({
        include: {
          resource: { select: { status: true } },
        },
      });
      for (const b of buckets) {
        if (b.resource.status === 'DELETED') continue;
        const agg = await this.db.storageObject.aggregate({
          where: { bucketId: b.id, isFolderMarker: false },
          _sum: { sizeBytes: true },
          _count: { _all: true },
        });
        const storedBytes = agg._sum.sizeBytes ?? b.usedBytes ?? 0n;
        const objCount = BigInt(agg._count._all ?? b.objectCount ?? 0);
        const reservedMiB = b.allocatedBytes / (1024n * 1024n);

        await record({
          workspaceId: b.workspaceId,
          resourceId: b.resourceId,
          resourceType: 'OBJECT_STORAGE',
          metricId: 'storage.stored_bytes',
          quantity: storedBytes,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: b.workspaceId,
          resourceId: b.resourceId,
          resourceType: 'OBJECT_STORAGE',
          metricId: 'storage.object_count',
          quantity: objCount,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: b.workspaceId,
          resourceId: b.resourceId,
          resourceType: 'OBJECT_STORAGE',
          metricId: 'storage.reserved_mib',
          quantity: reservedMiB,
          quality: 'OBSERVED',
        });
      }

      // 2. PostgreSQL DBaaS
      const dbs = await this.db.databaseInstance.findMany({
        include: {
          resource: { select: { status: true } },
        },
      });
      for (const dbInst of dbs) {
        if (dbInst.resource.status === 'DELETED') continue;
        const reservedMiB = dbInst.allocatedBytes / (1024n * 1024n);
        await record({
          workspaceId: dbInst.workspaceId,
          resourceId: dbInst.resourceId,
          resourceType: 'POSTGRESQL',
          metricId: 'database.reserved_mib',
          quantity: reservedMiB,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: dbInst.workspaceId,
          resourceId: dbInst.resourceId,
          resourceType: 'POSTGRESQL',
          metricId: 'database.provisioned_seconds',
          quantity: intervalSec,
          quality: 'OBSERVED',
        });

        try {
          const stats = await Promise.race([
            this.pgProvider.inspectDatabase(dbInst.physicalDatabase),
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error('pg stats timeout')), 3000)),
          ]);
          if (!stats.exists) {
            await record({
              workspaceId: dbInst.workspaceId,
              resourceId: dbInst.resourceId,
              resourceType: 'POSTGRESQL',
              metricId: 'database.observed_size_bytes',
              quantity: 0n,
              quality: 'UNAVAILABLE',
            });
          } else {
            await record({
              workspaceId: dbInst.workspaceId,
              resourceId: dbInst.resourceId,
              resourceType: 'POSTGRESQL',
              metricId: 'database.observed_size_bytes',
              quantity: BigInt(stats.sizeBytes ?? 0),
              quality: 'OBSERVED',
            });
            await record({
              workspaceId: dbInst.workspaceId,
              resourceId: dbInst.resourceId,
              resourceType: 'POSTGRESQL',
              metricId: 'database.active_connections',
              quantity: BigInt(stats.activeConnections ?? 0),
              quality: 'OBSERVED',
            });
          }
        } catch (err) {
          errors.push(`pg(${dbInst.id}): ${err instanceof Error ? err.message : 'unavailable'}`);
          await record({
            workspaceId: dbInst.workspaceId,
            resourceId: dbInst.resourceId,
            resourceType: 'POSTGRESQL',
            metricId: 'database.observed_size_bytes',
            quantity: 0n,
            quality: 'UNAVAILABLE',
          });
        }

        const backups = await this.db.databaseBackup.aggregate({
          where: { databaseId: dbInst.id, status: 'READY' },
          _sum: { sizeBytes: true },
        });
        await record({
          workspaceId: dbInst.workspaceId,
          resourceId: dbInst.resourceId,
          resourceType: 'POSTGRESQL',
          metricId: 'database.backup_bytes',
          quantity: backups._sum.sizeBytes ?? 0n,
          quality: 'OBSERVED',
        });
      }

      // 3. Keycloak Application Auth
      const auths = await this.db.authInstance.findMany({
        include: {
          resource: { select: { status: true } },
          _count: { select: { clients: true } },
        },
      });
      for (const auth of auths) {
        if (auth.resource.status === 'DELETED') continue;
        await record({
          workspaceId: auth.workspaceId,
          resourceId: auth.resourceId,
          resourceType: 'APP_AUTH',
          metricId: 'auth.active_instances',
          quantity: 1n,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: auth.workspaceId,
          resourceId: auth.resourceId,
          resourceType: 'APP_AUTH',
          metricId: 'auth.client_count',
          quantity: BigInt(auth._count.clients),
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: auth.workspaceId,
          resourceId: auth.resourceId,
          resourceType: 'APP_AUTH',
          metricId: 'auth.provisioned_seconds',
          quantity: intervalSec,
          quality: 'OBSERVED',
        });

        if (auth.lastObservedAt) {
          await record({
            workspaceId: auth.workspaceId,
            resourceId: auth.resourceId,
            resourceType: 'APP_AUTH',
            metricId: 'auth.managed_users',
            quantity: BigInt(auth.observedUserCount),
            quality: 'OBSERVED',
          });
        } else {
          await record({
            workspaceId: auth.workspaceId,
            resourceId: auth.resourceId,
            resourceType: 'APP_AUTH',
            metricId: 'auth.managed_users',
            quantity: 0n,
            quality: 'UNAVAILABLE',
          });
        }
      }

      // 4. Static Hosting
      const sites = await this.db.staticSite.findMany({
        include: {
          resource: { select: { status: true } },
          deployments: {
            where: { status: { not: 'FAILED' } },
            include: { artifact: true },
          },
        },
      });
      for (const site of sites) {
        if (site.resource.status === 'DELETED') continue;
        let artifactBytes = 0n;
        let extractedBytes = 0n;
        for (const dep of site.deployments) {
          artifactBytes += dep.artifact?.compressedBytes ?? dep.compressedBytes ?? 0n;
          extractedBytes += dep.extractedBytes ?? 0n;
        }
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.active_sites',
          quantity: 1n,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.retained_deployments',
          quantity: BigInt(site.deployments.length),
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.artifact_bytes',
          quantity: artifactBytes,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.extracted_bytes',
          quantity: extractedBytes,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.provisioned_seconds',
          quantity: intervalSec,
          quality: 'OBSERVED',
        });
        // Bounded Caddy traffic metrics are not configured — explicitly mark UNAVAILABLE, never 0
        await record({
          workspaceId: site.workspaceId,
          resourceId: site.resourceId,
          resourceType: 'STATIC_SITE',
          metricId: 'static.traffic_bytes',
          quantity: 0n,
          quality: 'UNAVAILABLE',
        });
      }

      // 5. Container Hosting
      const apps = await this.db.containerApplication.findMany({
        include: {
          resource: { select: { status: true } },
          observations: { orderBy: { observedAt: 'desc' }, take: 1 },
        },
      });
      for (const app of apps) {
        if (app.resource.status === 'DELETED') continue;
        await record({
          workspaceId: app.workspaceId,
          resourceId: app.resourceId,
          resourceType: 'CONTAINER_APP',
          metricId: 'container.app_count',
          quantity: 1n,
          quality: 'OBSERVED',
        });

        const runningSec = app.runtimeState === 'RUNNING' ? intervalSec : 0n;
        await record({
          workspaceId: app.workspaceId,
          resourceId: app.resourceId,
          resourceType: 'CONTAINER_APP',
          metricId: 'container.running_seconds',
          quantity: runningSec,
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: app.workspaceId,
          resourceId: app.resourceId,
          resourceType: 'CONTAINER_APP',
          metricId: 'container.reserved_mib_seconds',
          quantity: runningSec * BigInt(app.memoryMbLimit),
          quality: 'OBSERVED',
        });
        await record({
          workspaceId: app.workspaceId,
          resourceId: app.resourceId,
          resourceType: 'CONTAINER_APP',
          metricId: 'container.reserved_millicore_seconds',
          quantity: runningSec * BigInt(app.cpuMillicoresLimit),
          quality: 'OBSERVED',
        });

        const latestObs = app.observations[0];
        if (latestObs && windowEnd.getTime() - latestObs.observedAt.getTime() <= Number(intervalSec) * 2000) {
          await record({
            workspaceId: app.workspaceId,
            resourceId: app.resourceId,
            resourceType: 'CONTAINER_APP',
            metricId: 'container.observed_memory_bytes',
            quantity: latestObs.memoryUsageBytes,
            quality: 'OBSERVED',
          });
        } else {
          await record({
            workspaceId: app.workspaceId,
            resourceId: app.resourceId,
            resourceType: 'CONTAINER_APP',
            metricId: 'container.observed_memory_bytes',
            quantity: 0n,
            quality: 'UNAVAILABLE',
          });
        }
      }

      // 6. API Request Metering (flush Valkey counters if available)
      if (this.redis) {
        const keys = await this.redis.keys('meter:api:*:*');
        for (const key of keys.slice(0, 200)) {
          const parts = key.split(':');
          const wsId = parts[2];
          const kind = parts[3];
          if (!wsId || !kind) continue;
          const rawVal = await this.redis.getdel(key);
          const count = BigInt(Number(rawVal ?? '0') || 0);
          if (count <= 0n) continue;
          const metricId =
            kind === 'auth'
              ? 'api.authenticated_requests'
              : kind === 'failed'
                ? 'api.failed_auth_attempts'
                : 'api.rate_limited_requests';
          await record({
            workspaceId: wsId,
            resourceId: null,
            resourceType: 'OBJECT_STORAGE', // UsageEvent.resourceType is non-null ResourceType enum; metricId identifies PLATFORM
            metricId,
            quantity: count,
            quality: 'ESTIMATED',
            metadata: { note: 'Buffered Valkey counter flush; non-billable.' },
          });
        }
      }

      // 7. Evaluate workspace budget / quota threshold alerts (deduplicated)
      await this.evaluateWorkspaceThresholdAlerts(windowStart);

      const finalStatus = errors.length > 0 ? 'PARTIAL' : 'SUCCEEDED';
      await this.db.meteringRunRecord.update({
        where: { windowKey },
        data: {
          status: finalStatus,
          collectedCount,
          unavailableCount,
          errorSummary: errors.length > 0 ? errors.slice(0, 10).join('; ') : null,
          completedAt: new Date(),
        },
      });
      return { windowKey, windowStart, windowEnd, collectedCount, unavailableCount, status: finalStatus };
    } catch (err) {
      await this.db.meteringRunRecord.update({
        where: { windowKey },
        data: {
          status: 'FAILED',
          collectedCount,
          unavailableCount,
          errorSummary: err instanceof Error ? err.message : 'Unknown metering error',
          completedAt: new Date(),
        },
      });
      throw err;
    }
  }

  private async evaluateWorkspaceThresholdAlerts(now: Date): Promise<void> {
    const { periodStart } = getUtcBillingPeriod(now);
    const quotas = await this.db.workspaceQuota.findMany({
      include: {
        workspace: {
          select: {
            id: true,
            budgetConfig: true,
          },
        },
      },
    });
    const allocations = await this.db.resourceAllocation.groupBy({
      by: ['workspaceId', 'resourceType'],
      _sum: { count: true, storageMb: true },
    });
    const allocMap = new Map<string, { count: number; storageMb: number }>();
    for (const a of allocations) {
      allocMap.set(`${a.workspaceId}:${a.resourceType}`, {
        count: a._sum.count ?? 0,
        storageMb: a._sum.storageMb ?? 0,
      });
    }
    for (const q of quotas) {
      const thresholds = q.workspace.budgetConfig?.thresholdPercents ?? [80, 90, 100];
      if (q.workspace.budgetConfig && !q.workspace.budgetConfig.notifyInApp) continue;

      const used = allocMap.get(`${q.workspaceId}:${q.resourceType}`) ?? { count: 0, storageMb: 0 };
      const checks: Array<{ metricId: string; used: number; limit: number }> = [
        { metricId: `${q.resourceType}.count`, used: used.count, limit: q.maxCount },
        { metricId: `${q.resourceType}.storage_mib`, used: used.storageMb, limit: q.maxStorageMb },
      ];
      for (const c of checks) {
        if (c.limit <= 0) continue;
        const pct = Math.floor((c.used * 100) / c.limit);
        for (const threshold of thresholds) {
          if (pct >= threshold) {
            await this.db.workspaceUsageAlert.upsert({
              where: {
                workspaceId_metricId_periodStart_thresholdPercent: {
                  workspaceId: q.workspaceId,
                  metricId: c.metricId,
                  periodStart,
                  thresholdPercent: threshold,
                },
              },
              create: {
                workspaceId: q.workspaceId,
                metricId: c.metricId,
                periodStart,
                thresholdPercent: threshold,
                utilizationPercent: pct,
                message: `${c.metricId} reached ${pct}% of allocated limit (${c.used}/${c.limit}).`,
              },
              update: {},
            });
          }
        }
      }
    }
  }
}
