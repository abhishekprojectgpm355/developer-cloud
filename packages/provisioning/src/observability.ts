export const TELEMETRY_ENGINE_STATUS = {
  activeBackend: 'BOUNDED_POSTGRES_WORKER_TELEMETRY',
  description:
    'Worker-driven bounded telemetry collector writing to indexed PostgreSQL time-series tables using existing Runtime Agent and provider metrics.',
  engines: [
    {
      name: 'Bounded Postgres + Worker Telemetry',
      status: 'ACTIVE',
      configured: true,
      reason: 'Active local telemetry backend with bounded retention and Valkey-locked sweeps.',
    },
    {
      name: 'Prometheus',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to local host RAM constraints (~471 MiB–1.24 GiB free on 7.91 GiB host); /api/v1/metrics scrape endpoint remains available.',
    },
    {
      name: 'Alertmanager',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to local host RAM constraints; threshold & incident evaluation runs in @cloud/worker.',
    },
    {
      name: 'OpenTelemetry Collector',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to local host RAM constraints.',
    },
    {
      name: 'Fluent Bit',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to local host RAM constraints; operational logs collected from Runtime Agent and platform DB.',
    },
    {
      name: 'OpenSearch',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to insufficient memory headroom (~471 MiB free RAM).',
    },
    {
      name: 'Perses',
      status: 'DEFERRED',
      configured: false,
      reason: 'Deferred due to local host RAM constraints; charts rendered natively in Developer Cloud Console.',
    },
  ],
} as const;

export const TELEMETRY_RETENTION_DEFAULTS = {
  samplingIntervalSec: 60,
  retentionHours: 24,
  maxSamplesPerResource: 1440,
  maxLogBytesPerWorkspace: 10 * 1024 * 1024, // 10 MiB
  maxLogEntryBytes: 8192,
  maxAlertRulesPerWorkspace: 50,
  maxQueryRangeHours: 168,
  maxChartPoints: 180,
  cleanupBatchSize: 500,
  staleThresholdMultiplier: 3, // 3x sampling interval = STALE
} as const;

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Bearer [REDACTED]'],
  [/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, '$1[REDACTED]$2'],
  [/\b(dc_live_[A-Za-z0-9_\-]{8,})\b/g, '[REDACTED_API_KEY]'],
  [/\b((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[REDACTED]'],
  [/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
];

export function sanitizeLogMessage(raw: string): {
  sanitized: string;
  redacted: boolean;
  sizeBytes: number;
} {
  // Strip ANSI escape sequences and unsafe C0/C1 control characters
  let cleaned = raw
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');

  let redacted = false;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    const next = cleaned.replace(pattern, replacement);
    if (next !== cleaned) {
      redacted = true;
      cleaned = next;
    }
  }

  const maxChars = TELEMETRY_RETENTION_DEFAULTS.maxLogEntryBytes;
  if (Buffer.byteLength(cleaned, 'utf8') > maxChars) {
    cleaned = Buffer.from(cleaned, 'utf8').subarray(0, maxChars - 16).toString('utf8') + '...[truncated]';
  }

  return {
    sanitized: cleaned,
    redacted,
    sizeBytes: Buffer.byteLength(cleaned, 'utf8'),
  };
}

export interface TimeSeriesPoint {
  collectedAt: string;
  value: number;
  isUnavailable: boolean;
}

export function downsampleTimeSeries(
  points: TimeSeriesPoint[],
  maxPoints: number = TELEMETRY_RETENTION_DEFAULTS.maxChartPoints,
): TimeSeriesPoint[] {
  if (points.length <= maxPoints) return points;
  const bucketSize = Math.ceil(points.length / maxPoints);
  const out: TimeSeriesPoint[] = [];
  for (let i = 0; i < points.length; i += bucketSize) {
    const slice = points.slice(i, i + bucketSize);
    const valid = slice.filter((p) => !p.isUnavailable);
    if (valid.length === 0) {
      const last = slice[slice.length - 1]!;
      out.push({ collectedAt: last.collectedAt, value: 0, isUnavailable: true });
    } else {
      const avg = valid.reduce((acc, p) => acc + p.value, 0) / valid.length;
      const last = valid[valid.length - 1]!;
      out.push({
        collectedAt: last.collectedAt,
        value: Math.round(avg * 1000) / 1000,
        isUnavailable: false,
      });
    }
  }
  return out;
}
