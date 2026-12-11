export const APPROVED_DATABASE_NAME = 'developer_cloud';
export const APPROVED_DATABASE_SCHEMA = 'cloud';
export const APPROVED_DATABASE_HOST = '127.0.0.1';
export const APPROVED_RUNTIME_ROLE = 'cloud_app';
export const APPROVED_MIGRATION_ROLE = 'cloud_migrator';
export const FORBIDDEN_BOOTSTRAP_ROLE = 'cloud_bootstrap';
export const OFFLINE_PLACEHOLDER_MARKER = 'offline_placeholder_do_not_use';

export const DEFAULT_POOL_MAX = 5;
export const DEFAULT_ACQUIRE_TIMEOUT_MS = 5000;
export const DEFAULT_IDLE_TIMEOUT_MS = 30000;

export interface RuntimeDatabaseConfig {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly schema: string;
  readonly user: string;
  readonly password: string;
  readonly poolMax: number;
  readonly connectionTimeoutMillis: number;
  readonly idleTimeoutMillis: number;
}

export interface MigrationDatabaseConfig {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly schema: string;
  readonly user: string;
  readonly password: string;
}

function parseValidatedPort(rawPort: string | undefined): number {
  if (!rawPort || !/^\d+$/.test(rawPort)) {
    throw new Error('Invalid or missing POSTGRES_PORT.');
  }
  const port = Number(rawPort);
  if (port !== 5432 && port !== 55432) {
    throw new Error('Unexpected POSTGRES_PORT. Only 5432 or 55432 is permitted.');
  }
  return port;
}

function parsePositiveInt(raw: string | undefined, fallback: number, maxAllowed: number, name: string): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid integer configuration for ${name}.`);
  }
  const val = Number(raw);
  if (val < 1 || val > maxAllowed) {
    throw new Error(`Out-of-range configuration for ${name} (1..${maxAllowed}).`);
  }
  return val;
}

function assertCommonTarget(env: Record<string, string | undefined>): { host: string; port: number; database: string; schema: string } {
  const host = env.POSTGRES_HOST;
  if (host !== APPROVED_DATABASE_HOST) {
    throw new Error('Unexpected POSTGRES_HOST. Only 127.0.0.1 is permitted.');
  }

  const database = env.POSTGRES_DB;
  if (database !== APPROVED_DATABASE_NAME) {
    throw new Error('Unexpected POSTGRES_DB. Expected developer_cloud.');
  }

  const schema = env.POSTGRES_SCHEMA ?? APPROVED_DATABASE_SCHEMA;
  if (schema !== APPROVED_DATABASE_SCHEMA) {
    throw new Error('Unexpected POSTGRES_SCHEMA. Expected cloud.');
  }

  const port = parseValidatedPort(env.POSTGRES_PORT);
  return { host, port, database, schema };
}

function assertValidSecret(secret: string | undefined, label: string): string {
  if (!secret || secret.trim().length === 0) {
    throw new Error(`Missing ${label}.`);
  }
  if (secret.includes(OFFLINE_PLACEHOLDER_MARKER) || secret === 'invalid') {
    throw new Error(`Refusing placeholder credential for ${label}.`);
  }
  return secret;
}

function redactText(raw: string, extraSecrets: readonly string[]): string {
  let text = raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"\\]+/gi, 'postgresql://[REDACTED]')
    .replace(
      /(\\"?(?:password|POSTGRES_APP_PASSWORD|POSTGRES_MIGRATOR_PASSWORD|POSTGRES_PASSWORD|PRISMA_MIGRATION_DATABASE_URL|DATABASE_URL)\\?"?\s*[:=]\s*\\?"?)[^"\s,}]+/gi,
      '$1[REDACTED]'
    )
    .replace(/\b[a-f0-9]{64}\b/gi, '[REDACTED_HEX64]');

  for (const secret of extraSecrets) {
    if (!secret || secret.length === 0) continue;
    const variants = new Set([
      secret,
      encodeURIComponent(secret),
      JSON.stringify(secret).slice(1, -1),
    ]);
    for (const v of variants) {
      if (v.length > 0) {
        text = text.split(v).join('[REDACTED]');
      }
    }
  }
  return text;
}

export function sanitizeDatabaseError(
  error: unknown,
  extraSecrets: readonly string[] = []
): Error {
  if (error instanceof AggregateError) {
    const sanitizedErrors = error.errors.map((e) => sanitizeDatabaseError(e, extraSecrets));
    return new AggregateError(sanitizedErrors, redactText(error.message, extraSecrets));
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const cause =
    error instanceof Error && 'cause' in error && error.cause !== undefined
      ? sanitizeDatabaseError(error.cause, extraSecrets)
      : undefined;

  const sanitized = new Error(
    redactText(rawMessage, extraSecrets),
    cause !== undefined ? { cause } : undefined
  );
  sanitized.name = error instanceof Error ? error.name : 'Error';
  return sanitized;
}

export function validateRuntimeDatabaseConfig(input: unknown): RuntimeDatabaseConfig {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('RuntimeDatabaseConfig must be a non-null object.');
  }

  const candidate = input as Record<string, unknown>;

  if ('url' in candidate || 'connectionString' in candidate || 'migrationUrl' in candidate) {
    throw new Error('Raw connection strings are not permitted in RuntimeDatabaseConfig.');
  }
  if ('POSTGRES_PASSWORD' in candidate || 'POSTGRES_MIGRATOR_PASSWORD' in candidate) {
    throw new Error('Privileged password fields are not permitted in RuntimeDatabaseConfig.');
  }

  if (candidate.host !== APPROVED_DATABASE_HOST) {
    throw new Error('Unexpected host. Only 127.0.0.1 is permitted.');
  }
  if (typeof candidate.port !== 'number' || !Number.isInteger(candidate.port) || (candidate.port !== 5432 && candidate.port !== 55432)) {
    throw new Error('Unexpected port. Only 5432 or 55432 is permitted.');
  }
  if (candidate.database !== APPROVED_DATABASE_NAME) {
    throw new Error('Unexpected database. Expected developer_cloud.');
  }
  if (candidate.schema !== APPROVED_DATABASE_SCHEMA) {
    throw new Error('Unexpected schema. Expected cloud.');
  }

  if (typeof candidate.user !== 'string' || candidate.user.length === 0) {
    throw new Error('Missing runtime user.');
  }
  if (candidate.user === FORBIDDEN_BOOTSTRAP_ROLE) {
    throw new Error('Bootstrap role is forbidden in Prisma runtime configuration.');
  }
  if (candidate.user === APPROVED_MIGRATION_ROLE) {
    throw new Error('Migration role is forbidden in Prisma runtime configuration.');
  }
  if (candidate.user !== APPROVED_RUNTIME_ROLE) {
    throw new Error('Unexpected runtime role; expected cloud_app.');
  }

  const password = assertValidSecret(
    typeof candidate.password === 'string' ? candidate.password : undefined,
    'runtime password'
  );

  if (typeof candidate.poolMax !== 'number' || !Number.isInteger(candidate.poolMax) || candidate.poolMax < 1 || candidate.poolMax > 5) {
    throw new Error('Out-of-range configuration for poolMax (1..5).');
  }
  if (
    typeof candidate.connectionTimeoutMillis !== 'number' ||
    !Number.isInteger(candidate.connectionTimeoutMillis) ||
    candidate.connectionTimeoutMillis < 1 ||
    candidate.connectionTimeoutMillis > 30000
  ) {
    throw new Error('Out-of-range configuration for connectionTimeoutMillis (1..30000).');
  }
  if (
    typeof candidate.idleTimeoutMillis !== 'number' ||
    !Number.isInteger(candidate.idleTimeoutMillis) ||
    candidate.idleTimeoutMillis < 1 ||
    candidate.idleTimeoutMillis > 300000
  ) {
    throw new Error('Out-of-range configuration for idleTimeoutMillis (1..300000).');
  }

  return Object.freeze({
    host: candidate.host,
    port: candidate.port,
    database: candidate.database,
    schema: candidate.schema,
    user: candidate.user,
    password,
    poolMax: candidate.poolMax,
    connectionTimeoutMillis: candidate.connectionTimeoutMillis,
    idleTimeoutMillis: candidate.idleTimeoutMillis,
  });
}

export function loadRuntimeDatabaseConfig(
  env: Record<string, string | undefined> = process.env
): RuntimeDatabaseConfig {
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    throw new Error('Conflicting DATABASE_URL is not permitted; use allowlisted POSTGRES_* variables.');
  }
  if (env.PRISMA_MIGRATION_DATABASE_URL && env.PRISMA_MIGRATION_DATABASE_URL.trim().length > 0) {
    throw new Error('Migration URL must not be supplied to runtime configuration.');
  }
  if (env.POSTGRES_PASSWORD && env.POSTGRES_PASSWORD.trim().length > 0) {
    throw new Error('Bootstrap password POSTGRES_PASSWORD must not be supplied to runtime configuration.');
  }
  if (env.POSTGRES_MIGRATOR_PASSWORD && env.POSTGRES_MIGRATOR_PASSWORD.trim().length > 0) {
    throw new Error('Migration password POSTGRES_MIGRATOR_PASSWORD must not be supplied to runtime configuration.');
  }

  const target = assertCommonTarget(env);
  const user = env.POSTGRES_APP_USER;

  if (!user) {
    throw new Error('Missing POSTGRES_APP_USER.');
  }
  if (user === FORBIDDEN_BOOTSTRAP_ROLE) {
    throw new Error('Bootstrap role is forbidden in Prisma runtime configuration.');
  }
  if (user === APPROVED_MIGRATION_ROLE) {
    throw new Error('Migration role is forbidden in Prisma runtime configuration.');
  }
  if (user !== APPROVED_RUNTIME_ROLE) {
    throw new Error('Unexpected runtime role; expected cloud_app.');
  }

  const password = assertValidSecret(env.POSTGRES_APP_PASSWORD, 'POSTGRES_APP_PASSWORD');

  return validateRuntimeDatabaseConfig({
    ...target,
    user,
    password,
    poolMax: parsePositiveInt(env.DATABASE_POOL_MAX, DEFAULT_POOL_MAX, 5, 'DATABASE_POOL_MAX'),
    connectionTimeoutMillis: parsePositiveInt(
      env.DATABASE_POOL_ACQUIRE_TIMEOUT_MS,
      DEFAULT_ACQUIRE_TIMEOUT_MS,
      30000,
      'DATABASE_POOL_ACQUIRE_TIMEOUT_MS'
    ),
    idleTimeoutMillis: parsePositiveInt(
      env.DATABASE_POOL_IDLE_TIMEOUT_MS,
      DEFAULT_IDLE_TIMEOUT_MS,
      300000,
      'DATABASE_POOL_IDLE_TIMEOUT_MS'
    ),
  });
}

export function loadMigrationDatabaseConfig(
  env: Record<string, string | undefined> = process.env
): MigrationDatabaseConfig {
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    throw new Error('Conflicting DATABASE_URL is not permitted; use allowlisted POSTGRES_* variables.');
  }

  const target = assertCommonTarget(env);
  const user = env.POSTGRES_MIGRATOR_USER;

  if (!user) {
    throw new Error('Missing POSTGRES_MIGRATOR_USER.');
  }
  if (user === FORBIDDEN_BOOTSTRAP_ROLE) {
    throw new Error('Bootstrap role is forbidden in Prisma migration configuration.');
  }
  if (user === APPROVED_RUNTIME_ROLE) {
    throw new Error('Runtime role is forbidden in Prisma migration configuration.');
  }
  if (user !== APPROVED_MIGRATION_ROLE) {
    throw new Error('Unexpected migration role; expected cloud_migrator.');
  }

  const password = assertValidSecret(env.POSTGRES_MIGRATOR_PASSWORD, 'POSTGRES_MIGRATOR_PASSWORD');

  return {
    ...target,
    user,
    password,
  };
}

export function buildPostgresUrl(config: RuntimeDatabaseConfig | MigrationDatabaseConfig): string {
  const encodedUser = encodeURIComponent(config.user);
  const encodedPassword = encodeURIComponent(config.password);
  const encodedDb = encodeURIComponent(config.database);
  const encodedSchema = encodeURIComponent(config.schema);
  return `postgresql://${encodedUser}:${encodedPassword}@${config.host}:${config.port}/${encodedDb}?schema=${encodedSchema}`;
}
