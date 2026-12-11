import { createDatabaseClient, loadRuntimeDatabaseConfig } from '@cloud/database';
import {
  ProviderRegistry,
  RESOURCE_OPERATIONS_QUEUE,
  ResourceOperationJobPayload,
} from '@cloud/provisioning';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { loadWorkerConfig } from './config';
import { MeteringCollector } from './metering-collector';
import { ScheduledJobDispatcher } from './scheduler';
import { TelemetryCollector } from './telemetry-collector';
import { ContainerRecoveryReconciler } from './recovery-reconciler';
import { SubscriptionRenewalWorker } from './renewal-worker';
import {
  JobEnqueuer,
  ResourceOperationProcessor,
  UnrecoverableOperationError,
  jobNameForOperation,
} from './processor';

async function bootstrap(): Promise<void> {
  const config = loadWorkerConfig();
  const dbClient = createDatabaseClient(loadRuntimeDatabaseConfig());
  const db = await dbClient.getVerifiedClient();
  const registry = new ProviderRegistry();

  const connection = new IORedis({
    host: config.valkeyHost,
    port: config.valkeyPort,
    password: config.valkeyPassword,
    maxRetriesPerRequest: null,
  });

  const queue = new Queue<ResourceOperationJobPayload>(RESOURCE_OPERATIONS_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 1000,
      },
      removeOnComplete: { count: 500 },
      removeOnFail: { count: 500 },
    },
  });

  const enqueuer: JobEnqueuer = {
    async enqueueOperation(payload: ResourceOperationJobPayload): Promise<void> {
      await queue.add(jobNameForOperation(payload.operationType), payload, {
        jobId: `op_${payload.operationId}`,
      });
    },
  };

  const processor = new ResourceOperationProcessor(db, registry, enqueuer);

  const worker = new Worker<ResourceOperationJobPayload>(
    RESOURCE_OPERATIONS_QUEUE,
    async (job) => {
      try {
        return await processor.processOperation(job.data);
      } catch (err) {
        if (err instanceof UnrecoverableOperationError) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    {
      connection,
      concurrency: config.concurrency,
    },
  );

  worker.on('failed', (job, err) => {
    console.error(
      `[worker] job ${job?.id ?? 'unknown'} (${job?.name ?? 'unknown'}) failed: ${err.message}`,
    );
  });

  worker.on('completed', (job, result) => {
    console.log(`[worker] job ${job.id} (${job.name}) completed: ${JSON.stringify(result)}`);
  });

  let outboxBusy = false;
  const outboxTimer = setInterval(() => {
    if (outboxBusy) return;
    outboxBusy = true;
    processor
      .dispatchPendingOutboxEvents()
      .catch((err) => {
        console.error('[worker] outbox dispatch error:', err);
      })
      .finally(() => {
        outboxBusy = false;
      });
  }, config.outboxPollIntervalMs);

  let staleBusy = false;
  const staleTimer = setInterval(() => {
    if (staleBusy) return;
    staleBusy = true;
    processor
      .recoverStaleOperations(config.staleOperationThresholdMs)
      .catch((err) => {
        console.error('[worker] stale operation recovery error:', err);
      })
      .finally(() => {
        staleBusy = false;
      });
  }, config.staleCheckIntervalMs);

  const meteringIntervalSec = Math.max(60, Number(process.env.METERING_INTERVAL_SECONDS ?? 300));
  const meteringCollector = new MeteringCollector(db, connection, meteringIntervalSec);
  let meteringBusy = false;
  const runMeteringSweep = () => {
    if (meteringBusy || shuttingDown) return;
    meteringBusy = true;
    meteringCollector
      .collectWindow(new Date())
      .then((res) => {
        if (res.status !== 'SKIPPED_LOCKED') {
          console.log(
            `[worker] metering window ${res.windowKey} (${res.status}): collected=${res.collectedCount}, unavailable=${res.unavailableCount}`,
          );
        }
      })
      .catch((err) => {
        console.error('[worker] metering sweep error:', err);
      })
      .finally(() => {
        meteringBusy = false;
      });
  };
  const meteringTimer = setInterval(runMeteringSweep, meteringIntervalSec * 1000);
  const initialMeteringTimeout = setTimeout(runMeteringSweep, 5000);

  const scheduler = new ScheduledJobDispatcher(db);
  let schedulerBusy = false;
  const schedulerTimer = setInterval(() => {
    if (schedulerBusy || shuttingDown) return;
    schedulerBusy = true;
    scheduler
      .dispatchDueSchedules(new Date())
      .catch((err) => {
        console.error('[worker] scheduler dispatch error:', err);
      })
      .finally(() => {
        schedulerBusy = false;
      });
  }, 5000);

  const telemetryIntervalSec = Math.max(15, Number(process.env.TELEMETRY_INTERVAL_SECONDS ?? 60));
  const telemetryCollector = new TelemetryCollector(db, connection, telemetryIntervalSec);
  let telemetryBusy = false;
  const runTelemetrySweep = () => {
    if (telemetryBusy || shuttingDown) return;
    telemetryBusy = true;
    telemetryCollector
      .collectSweep(new Date())
      .then((res) => {
        if (res.status !== 'SKIPPED_LOCKED') {
          console.log(
            `[worker] telemetry sweep (${res.status}): metrics=${res.metricsCount}, health=${res.healthCount}, logs=${res.logsCount}, alerts=${res.alertsEvaluated}`,
          );
        }
      })
      .catch((err) => {
        console.error('[worker] telemetry sweep error:', err);
      })
      .finally(() => {
        telemetryBusy = false;
      });
  };
  const telemetryTimer = setInterval(runTelemetrySweep, telemetryIntervalSec * 1000);
  const initialTelemetryTimeout = setTimeout(runTelemetrySweep, 3000);

  const recoveryReconciler = new ContainerRecoveryReconciler(db, connection);
  let recoveryBusy = false;
  const runRecoverySweep = () => {
    if (recoveryBusy || shuttingDown) return;
    recoveryBusy = true;
    recoveryReconciler
      .reconcileAll(new Date())
      .then((res) => {
        if (res.recovered > 0 || res.failed > 0) {
          console.log(
            `[worker] container recovery (${res.status}): checked=${res.checked}, recovered=${res.recovered}, failed=${res.failed}`,
          );
        }
      })
      .catch((err) => {
        console.error('[worker] container recovery error:', err);
      })
      .finally(() => {
        recoveryBusy = false;
      });
  };
  const recoveryTimer = setInterval(runRecoverySweep, 10_000);
  const initialRecoveryTimeout = setTimeout(runRecoverySweep, 4000);

  const renewalWorker = new SubscriptionRenewalWorker(db, connection);
  let renewalBusy = false;
  const runRenewalSweep = () => {
    if (renewalBusy || shuttingDown) return;
    renewalBusy = true;
    renewalWorker
      .runSweep(new Date())
      .then((res) => {
        if (res.renewedCount > 0 || res.revertedToFreeCount > 0 || res.expiredGraceCount > 0) {
          console.log(
            `[worker] subscription renewal (${res.status}): checked=${res.checkedCount}, renewed=${res.renewedCount}, reverted=${res.revertedToFreeCount}, expiredGrace=${res.expiredGraceCount}`,
          );
        }
      })
      .catch((err) => {
        console.error('[worker] subscription renewal error:', err);
      })
      .finally(() => {
        renewalBusy = false;
      });
  };
  const renewalTimer = setInterval(runRenewalSweep, 60_000);
  const initialRenewalTimeout = setTimeout(runRenewalSweep, 5000);

  // Run an immediate outbox sweep on startup
  await processor.dispatchPendingOutboxEvents().catch((err) => {
    console.error('[worker] initial outbox sweep error:', err);
  });

  console.log(
    `[worker] @cloud/worker listening on queue "${RESOURCE_OPERATIONS_QUEUE}" (concurrency=${config.concurrency})`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] received ${signal}, shutting down gracefully...`);
    clearTimeout(initialMeteringTimeout);
    clearTimeout(initialTelemetryTimeout);
    clearTimeout(initialRecoveryTimeout);
    clearTimeout(initialRenewalTimeout);
    clearInterval(meteringTimer);
    clearInterval(telemetryTimer);
    clearInterval(recoveryTimer);
    clearInterval(renewalTimer);
    clearInterval(schedulerTimer);
    clearInterval(outboxTimer);
    clearInterval(staleTimer);
    await worker.close();
    await queue.close();
    await connection.quit();
    await dbClient.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  console.error('[worker] fatal startup error:', err);
  process.exit(1);
});
