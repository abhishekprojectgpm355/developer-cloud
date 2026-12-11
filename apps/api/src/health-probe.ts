const PROBE_INTERVAL_MS = 1_000;

export function shareHealthProbe(probe: () => Promise<boolean>): () => Promise<boolean> {
  let pending: Promise<boolean> | undefined;
  let snapshot: { healthy: boolean; expiresAt: number } | undefined;

  return async () => {
    if (snapshot && performance.now() < snapshot.expiresAt) return snapshot.healthy;

    pending ??= Promise.resolve().then(probe).catch(() => false).then((healthy) => {
      snapshot = { healthy, expiresAt: performance.now() + PROBE_INTERVAL_MS };
      pending = undefined;
      return healthy;
    });
    return pending;
  };
}
