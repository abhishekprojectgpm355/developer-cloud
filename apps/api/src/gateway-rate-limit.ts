export function createGatewayRateLimiter(windowMs: number, requestsPerSource: number, maxSources: number) {
  const sources = new Map<string, { requests: number; expiresAt: number }>();

  return (source: string, now = performance.now()): boolean => {
    // Insertion order matches expiration order because every entry has the same lifetime.
    for (const [key, entry] of sources) {
      if (entry.expiresAt > now) break;
      sources.delete(key);
    }

    const entry = sources.get(source);
    if (entry) {
      if (entry.requests >= requestsPerSource) return false;
      entry.requests += 1;
      return true;
    }

    if (sources.size >= maxSources) return false;
    sources.set(source, { requests: 1, expiresAt: now + windowMs });
    return true;
  };
}
