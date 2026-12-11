import { ProvisioningError } from './types';
import { validateContainerEnvKey, validateContainerEnvValue } from './container-provider';

export type StaticResponseHeadersPreset = 'STANDARD' | 'STRICT_SECURITY' | 'CORS_PUBLIC';
export type StaticCacheControlPreset = 'BALANCED' | 'NO_CACHE' | 'IMMUTABLE_ASSETS';

export interface StaticRedirectRule {
  from: string;
  to: string;
  status: 301 | 302;
}

export interface StaticHostingStructuredConfig {
  indexDocument: string;
  redirects: StaticRedirectRule[];
  responseHeadersPreset: StaticResponseHeadersPreset;
  cacheControlPreset: StaticCacheControlPreset;
}

export const DEFAULT_STATIC_HOSTING_CONFIG: StaticHostingStructuredConfig = {
  indexDocument: 'index.html',
  redirects: [],
  responseHeadersPreset: 'STANDARD',
  cacheControlPreset: 'BALANCED',
};

const RESERVED_PATH_PREFIXES = ['/api/', '/_next/', '/.well-known/'];
const SAFE_INDEX_RE = /^[a-zA-Z0-9._-]{1,64}\.html?$/;

function assertNoControlOrCrlf(value: string, field: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new ProvisioningError('INVALID_HOSTING_CONFIG', `${field} contains forbidden control characters`, false);
  }
}

export function validateStaticHostingConfig(raw: unknown): StaticHostingStructuredConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STATIC_HOSTING_CONFIG };
  }
  const obj = raw as Record<string, unknown>;

  let indexDocument = DEFAULT_STATIC_HOSTING_CONFIG.indexDocument;
  if (obj.indexDocument !== undefined) {
    if (typeof obj.indexDocument !== 'string') {
      throw new ProvisioningError('INVALID_HOSTING_CONFIG', 'indexDocument must be a string', false);
    }
    const trimmed = obj.indexDocument.trim();
    assertNoControlOrCrlf(trimmed, 'indexDocument');
    if (!SAFE_INDEX_RE.test(trimmed) || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
      throw new ProvisioningError(
        'INVALID_HOSTING_CONFIG',
        'indexDocument must be a safe relative HTML filename (e.g. index.html)',
        false,
      );
    }
    indexDocument = trimmed;
  }

  let responseHeadersPreset: StaticResponseHeadersPreset = 'STANDARD';
  if (obj.responseHeadersPreset !== undefined) {
    if (
      obj.responseHeadersPreset !== 'STANDARD' &&
      obj.responseHeadersPreset !== 'STRICT_SECURITY' &&
      obj.responseHeadersPreset !== 'CORS_PUBLIC'
    ) {
      throw new ProvisioningError('INVALID_HOSTING_CONFIG', 'Unsupported responseHeadersPreset', false);
    }
    responseHeadersPreset = obj.responseHeadersPreset;
  }

  let cacheControlPreset: StaticCacheControlPreset = 'BALANCED';
  if (obj.cacheControlPreset !== undefined) {
    if (
      obj.cacheControlPreset !== 'BALANCED' &&
      obj.cacheControlPreset !== 'NO_CACHE' &&
      obj.cacheControlPreset !== 'IMMUTABLE_ASSETS'
    ) {
      throw new ProvisioningError('INVALID_HOSTING_CONFIG', 'Unsupported cacheControlPreset', false);
    }
    cacheControlPreset = obj.cacheControlPreset;
  }

  const redirects: StaticRedirectRule[] = [];
  if (obj.redirects !== undefined) {
    if (!Array.isArray(obj.redirects) || obj.redirects.length > 20) {
      throw new ProvisioningError('INVALID_HOSTING_CONFIG', 'redirects must be an array of at most 20 rules', false);
    }
    for (const item of obj.redirects) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ProvisioningError('INVALID_HOSTING_CONFIG', 'Invalid redirect rule entry', false);
      }
      const r = item as Record<string, unknown>;
      const from = typeof r.from === 'string' ? r.from.trim() : '';
      const to = typeof r.to === 'string' ? r.to.trim() : '';
      const status = r.status === 301 || r.status === 302 ? r.status : 302;
      assertNoControlOrCrlf(from, 'redirect.from');
      assertNoControlOrCrlf(to, 'redirect.to');

      if (
        !from.startsWith('/') ||
        from.startsWith('//') ||
        from.includes('..') ||
        /\s/.test(from) ||
        RESERVED_PATH_PREFIXES.some((p) => from === p.slice(0, -1) || from.startsWith(p))
      ) {
        throw new ProvisioningError(
          'INVALID_HOSTING_CONFIG',
          `Invalid redirect source path "${from}": must be a safe relative path`,
          false,
        );
      }
      if (
        !to ||
        to.startsWith('//') ||
        to.includes('..') ||
        /\s/.test(to) ||
        (!to.startsWith('/') && !to.startsWith('https://') && !to.startsWith('http://'))
      ) {
        throw new ProvisioningError(
          'INVALID_HOSTING_CONFIG',
          `Invalid redirect target "${to}": must start with /, https://, or http://`,
          false,
        );
      }
      redirects.push({ from, to, status });
    }
  }

  return {
    indexDocument,
    redirects,
    responseHeadersPreset,
    cacheControlPreset,
  };
}

export function buildPreviewHostname(
  subdomainLabel: string,
  deploymentId: string,
  baseDomain: string,
): string {
  const shortDep = deploymentId
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(-8);
  const safeSub = subdomainLabel
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 36);
  return `p-${shortDep}-${safeSub}.${baseDomain.toLowerCase()}`;
}

export interface ContainerHealthCheckConfig {
  containerPort: number;
  healthCheckPath: string;
  healthIntervalSeconds: number;
  healthTimeoutSeconds: number;
  healthRetries: number;
  healthStartPeriodSeconds: number;
}

export function validateContainerHealthCheckConfig(input: {
  containerPort: unknown;
  healthCheckPath: unknown;
  healthIntervalSeconds?: unknown;
  healthTimeoutSeconds?: unknown;
  healthRetries?: unknown;
  healthStartPeriodSeconds?: unknown;
}): ContainerHealthCheckConfig {
  const port = Number(input.containerPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ProvisioningError('INVALID_HEALTH_CONFIG', 'containerPort must be an integer between 1 and 65535', false);
  }

  const rawPath = typeof input.healthCheckPath === 'string' ? input.healthCheckPath.trim() : '/';
  assertNoControlOrCrlf(rawPath, 'healthCheckPath');
  if (
    !rawPath.startsWith('/') ||
    rawPath.startsWith('//') ||
    rawPath.includes('..') ||
    rawPath.includes('://') ||
    /\s/.test(rawPath) ||
    rawPath.length > 128
  ) {
    throw new ProvisioningError(
      'INVALID_HEALTH_CONFIG',
      'healthCheckPath must be a safe relative HTTP path starting with /',
      false,
    );
  }

  const interval = input.healthIntervalSeconds === undefined ? 30 : Number(input.healthIntervalSeconds);
  const timeout = input.healthTimeoutSeconds === undefined ? 5 : Number(input.healthTimeoutSeconds);
  const retries = input.healthRetries === undefined ? 3 : Number(input.healthRetries);
  const startPeriod = input.healthStartPeriodSeconds === undefined ? 10 : Number(input.healthStartPeriodSeconds);

  if (!Number.isInteger(interval) || interval < 5 || interval > 300) {
    throw new ProvisioningError('INVALID_HEALTH_CONFIG', 'healthIntervalSeconds must be 5..300', false);
  }
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 30 || timeout >= interval) {
    throw new ProvisioningError('INVALID_HEALTH_CONFIG', 'healthTimeoutSeconds must be 1..30 and < interval', false);
  }
  if (!Number.isInteger(retries) || retries < 1 || retries > 10) {
    throw new ProvisioningError('INVALID_HEALTH_CONFIG', 'healthRetries must be 1..10', false);
  }
  if (!Number.isInteger(startPeriod) || startPeriod < 0 || startPeriod > 120) {
    throw new ProvisioningError('INVALID_HEALTH_CONFIG', 'healthStartPeriodSeconds must be 0..120', false);
  }

  return {
    containerPort: port,
    healthCheckPath: rawPath,
    healthIntervalSeconds: interval,
    healthTimeoutSeconds: timeout,
    healthRetries: retries,
    healthStartPeriodSeconds: startPeriod,
  };
}

export function parseContainerEnvBulkImport(
  rawText: string,
  isSecret = false,
): Array<{ key: string; value: string; isSecret: boolean }> {
  if (typeof rawText !== 'string' || rawText.length > 32_768) {
    throw new ProvisioningError('INVALID_ENV_BULK', 'Bulk import payload exceeds 32 KiB limit', false);
  }
  const lines = rawText.split(/\r?\n/);
  const parsed: Array<{ key: string; value: string; isSecret: boolean }> = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      throw new ProvisioningError('INVALID_ENV_BULK', `Line ${i + 1}: expected KEY=VALUE format`, false);
    }
    const rawKey = trimmed.slice(0, eqIdx).trim();
    let rawVal = trimmed.slice(eqIdx + 1).trim();
    if (
      (rawVal.startsWith('"') && rawVal.endsWith('"') && rawVal.length >= 2) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'") && rawVal.length >= 2)
    ) {
      rawVal = rawVal.slice(1, -1);
    }
    const key = validateContainerEnvKey(rawKey);
    const value = validateContainerEnvValue(rawVal);
    if (seen.has(key)) {
      throw new ProvisioningError('INVALID_ENV_BULK', `Duplicate key "${key}" in bulk import`, false);
    }
    seen.add(key);
    parsed.push({ key, value, isSecret });
    if (parsed.length > 50) {
      throw new ProvisioningError('INVALID_ENV_BULK', 'Bulk import is limited to 50 variables per request', false);
    }
  }
  return parsed;
}
