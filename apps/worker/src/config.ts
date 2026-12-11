export interface WorkerConfig {
  valkeyHost: string;
  valkeyPort: number;
  valkeyPassword: string;
  concurrency: number;
  outboxPollIntervalMs: number;
  staleCheckIntervalMs: number;
  staleOperationThresholdMs: number;
}

export function loadWorkerConfig(): WorkerConfig {
  const valkeyPassword = process.env.VALKEY_PASSWORD;
  if (!valkeyPassword) {
    throw new Error('VALKEY_PASSWORD is required for @cloud/worker');
  }

  return {
    valkeyHost: process.env.VALKEY_HOST ?? '127.0.0.1',
    valkeyPort: Number(process.env.VALKEY_PORT ?? '6379'),
    valkeyPassword,
    concurrency: Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? '4')),
    outboxPollIntervalMs: Math.max(250, Number(process.env.OUTBOX_POLL_INTERVAL_MS ?? '1000')),
    staleCheckIntervalMs: Math.max(5000, Number(process.env.STALE_CHECK_INTERVAL_MS ?? '30000')),
    staleOperationThresholdMs: Math.max(10000, Number(process.env.STALE_OPERATION_THRESHOLD_MS ?? '120000')),
  };
}
