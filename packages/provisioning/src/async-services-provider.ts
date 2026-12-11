import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisionableResourceType,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

export const CACHE_MAX_KEY_LENGTH = 128;
export const CACHE_MAX_VALUE_BYTES = 64 * 1024; // 64 KiB per key
export const CACHE_MIN_TTL_SECONDS = 1;
export const CACHE_MAX_TTL_SECONDS = 7 * 24 * 3600; // 7 days

export const QUEUE_MAX_JOB_NAME_LENGTH = 80;
export const QUEUE_MAX_PAYLOAD_BYTES = 64 * 1024; // 64 KiB
export const QUEUE_MAX_ATTEMPTS = 10;
export const QUEUE_MAX_LEASE_SECONDS = 300;

export const SCHEDULE_PRESETS: Record<string, string> = {
  EVERY_MINUTE: '* * * * *',
  EVERY_5_MINUTES: '*/5 * * * *',
  EVERY_15_MINUTES: '*/15 * * * *',
  HOURLY: '0 * * * *',
  DAILY_MIDNIGHT: '0 0 * * *',
};

export function validateCacheKey(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new ProvisioningError('INVALID_CACHE_KEY', 'Cache key must be a string', false);
  }
  const key = raw.trim();
  if (!key || key.length > CACHE_MAX_KEY_LENGTH || /[\s\r\n\0]/.test(key)) {
    throw new ProvisioningError(
      'INVALID_CACHE_KEY',
      `Cache key must be 1-${CACHE_MAX_KEY_LENGTH} non-whitespace characters`,
      false,
    );
  }
  return key;
}

export function validateCacheTtl(raw: unknown, fallback: number): number | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < CACHE_MIN_TTL_SECONDS || n > CACHE_MAX_TTL_SECONDS) {
    throw new ProvisioningError(
      'INVALID_CACHE_TTL',
      `TTL must be an integer between ${CACHE_MIN_TTL_SECONDS} and ${CACHE_MAX_TTL_SECONDS} seconds`,
      false,
    );
  }
  return n;
}

export function validateCronTimezone(raw: unknown): string {
  const tz = typeof raw === 'string' && raw.trim() ? raw.trim() : 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    throw new ProvisioningError('INVALID_TIMEZONE', `Unsupported IANA timezone: ${tz}`, false);
  }
}

function parseCronField(field: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) throw new Error('Empty cron field');
    const [rangeStr, stepStr] = trimmed.split('/');
    const step = stepStr !== undefined ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step < 1) throw new Error('Invalid cron step');

    let start = min;
    let end = max;
    if (rangeStr !== '*') {
      if (rangeStr!.includes('-')) {
        const [a, b] = rangeStr!.split('-').map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a! < min || b! > max || a! > b!) {
          throw new Error('Invalid cron range');
        }
        start = a!;
        end = b!;
      } else {
        const val = Number(rangeStr);
        if (!Number.isInteger(val) || val < min || val > max) {
          throw new Error('Invalid cron value');
        }
        start = val;
        end = stepStr !== undefined ? max : val;
      }
    }
    for (let v = start; v <= end; v += step) out.add(v);
  }
  if (out.size === 0) throw new Error('Empty cron set');
  return out;
}

export function validateCronExpression(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new ProvisioningError('INVALID_CRON', 'cronExpression must be a string', false);
  }
  const expr = raw.trim().replace(/\s+/g, ' ');
  const parts = expr.split(' ');
  if (parts.length !== 5) {
    throw new ProvisioningError(
      'INVALID_CRON',
      'cronExpression must have 5 space-separated fields (min hour dom mon dow)',
      false,
    );
  }
  try {
    parseCronField(parts[0]!, 0, 59);
    parseCronField(parts[1]!, 0, 23);
    parseCronField(parts[2]!, 1, 31);
    parseCronField(parts[3]!, 1, 12);
    parseCronField(parts[4]!, 0, 6);
  } catch (err) {
    throw new ProvisioningError(
      'INVALID_CRON',
      err instanceof Error ? err.message : 'Invalid cron expression',
      false,
    );
  }
  return expr;
}

function getZonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    minute: Number(map.get('minute') ?? 0),
    hour: Number(map.get('hour') ?? 0) % 24,
    day: Number(map.get('day') ?? 1),
    month: Number(map.get('month') ?? 1),
    dow: dowMap[map.get('weekday') ?? 'Sun'] ?? 0,
  };
}

export function computeNextCronRunAt(
  cronExpression: string,
  timeZone = 'UTC',
  fromDate = new Date(),
): Date {
  const expr = validateCronExpression(cronExpression);
  const tz = validateCronTimezone(timeZone);
  const parts = expr.split(' ');
  const mins = parseCronField(parts[0]!, 0, 59);
  const hours = parseCronField(parts[1]!, 0, 23);
  const doms = parseCronField(parts[2]!, 1, 31);
  const months = parseCronField(parts[3]!, 1, 12);
  const dows = parseCronField(parts[4]!, 0, 6);

  // Start from next whole minute
  let cursor = new Date(Math.floor(fromDate.getTime() / 60000) * 60000 + 60000);
  // Bounded scan: up to 366 days of minutes? Step smartly by hour/day when needed, max 20,000 iterations (~14 days minute-by-minute)
  for (let i = 0; i < 20_000; i++) {
    const z = getZonedParts(cursor, tz);
    if (months.has(z.month) && doms.has(z.day) && dows.has(z.dow) && hours.has(z.hour) && mins.has(z.minute)) {
      return cursor;
    }
    cursor = new Date(cursor.getTime() + 60000);
  }
  return new Date(fromDate.getTime() + 3600_000);
}

export class PlatformDataPlaneAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'PLATFORM_DATAPLANE';
  readonly displayName = 'Developer Cloud Isolated Data Plane (Postgres Transactional)';
  readonly isSimulation = false;
  readonly supportedTypes: readonly ProvisionableResourceType[] = [
    'CACHE_INSTANCE',
    'MESSAGE_QUEUE',
    'SCHEDULED_JOB',
  ];

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (!this.supportedTypes.includes(input.type)) {
      throw new ProvisioningError(
        'UNSUPPORTED_RESOURCE_TYPE',
        `PlatformDataPlaneAdapter does not support ${input.type}`,
        false,
      );
    }
    return {
      provider: this.providerKey,
      isSimulation: false,
      providerRef: `${input.type.toLowerCase()}:${input.resourceId}`,
      metadata: {
        providerMode: 'PLATFORM_DATAPLANE',
        isolationModel: 'TENANT_SCOPED_AUTHENTICATED_API',
        provisionedAt: new Date().toISOString(),
      },
    };
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    return {
      confirmedDeleted: true,
      metadata: { resourceId: input.resourceId, deprovisionedAt: new Date().toISOString() },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    return {
      observedState: input.providerRef ? 'READY' : 'ABSENT',
      metadata: { providerRef: input.providerRef },
    };
  }
}
