import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RuntimeDatabaseConfig,
  buildPostgresUrl,
  createDatabaseClient,
  loadMigrationDatabaseConfig,
  loadRuntimeDatabaseConfig,
  sanitizeDatabaseError,
  validateRuntimeDatabaseConfig,
} from '../index';

const SAMPLE_RUNTIME_ENV = {
  POSTGRES_HOST: '127.0.0.1',
  POSTGRES_PORT: '55432',
  POSTGRES_DB: 'developer_cloud',
  POSTGRES_APP_USER: 'cloud_app',
  POSTGRES_APP_PASSWORD: 'a'.repeat(64),
};

const SAMPLE_MIGRATION_ENV = {
  POSTGRES_HOST: '127.0.0.1',
  POSTGRES_PORT: '55432',
  POSTGRES_DB: 'developer_cloud',
  POSTGRES_MIGRATOR_USER: 'cloud_migrator',
  POSTGRES_MIGRATOR_PASSWORD: 'b'.repeat(64),
};

const VALID_RUNTIME_CONFIG: RuntimeDatabaseConfig = {
  host: '127.0.0.1',
  port: 55432,
  database: 'developer_cloud',
  schema: 'cloud',
  user: 'cloud_app',
  password: 'a'.repeat(64),
  poolMax: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
};

test('loadRuntimeDatabaseConfig succeeds without migration or bootstrap credentials', () => {
  const cfg = loadRuntimeDatabaseConfig(SAMPLE_RUNTIME_ENV);
  assert.equal(cfg.user, 'cloud_app');
  assert.equal(cfg.port, 55432);
  assert.equal(cfg.poolMax, 5);
  assert.equal(cfg.connectionTimeoutMillis, 5000);
  assert.equal(cfg.idleTimeoutMillis, 30000);
});

test('loadMigrationDatabaseConfig succeeds without runtime or bootstrap credentials', () => {
  const cfg = loadMigrationDatabaseConfig(SAMPLE_MIGRATION_ENV);
  assert.equal(cfg.user, 'cloud_migrator');
  assert.equal(cfg.database, 'developer_cloud');
  assert.equal(cfg.schema, 'cloud');
});

test('PR07: loadRuntimeDatabaseConfig rejects bootstrap and migrator password env vars', () => {
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_PASSWORD: 'x'.repeat(64) }),
    /Bootstrap password POSTGRES_PASSWORD/
  );
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_MIGRATOR_PASSWORD: 'y'.repeat(64) }),
    /Migration password POSTGRES_MIGRATOR_PASSWORD/
  );
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, PRISMA_MIGRATION_DATABASE_URL: 'postgresql://cloud_migrator:secret@127.0.0.1:55432/developer_cloud' }),
    /Migration URL must not be supplied/
  );
});

test('rejects cloud_bootstrap in both runtime and migration configs', () => {
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_APP_USER: 'cloud_bootstrap' }),
    /Bootstrap role is forbidden/
  );
  assert.throws(
    () => loadMigrationDatabaseConfig({ ...SAMPLE_MIGRATION_ENV, POSTGRES_MIGRATOR_USER: 'cloud_bootstrap' }),
    /Bootstrap role is forbidden/
  );
});

test('rejects swapped runtime and migration roles', () => {
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_APP_USER: 'cloud_migrator' }),
    /Migration role is forbidden/
  );
  assert.throws(
    () => loadMigrationDatabaseConfig({ ...SAMPLE_MIGRATION_ENV, POSTGRES_MIGRATOR_USER: 'cloud_app' }),
    /Runtime role is forbidden/
  );
});

test('PR02: createDatabaseClient enforces runtime validation for direct JS/TS callers', () => {
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, user: 'cloud_bootstrap' }),
    /Bootstrap role is forbidden/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, user: 'cloud_migrator' }),
    /Migration role is forbidden/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, host: 'localhost' }),
    /Unexpected host/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, port: 5433 }),
    /Unexpected port/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, database: 'postgres' }),
    /Unexpected database/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, schema: 'public' }),
    /Unexpected schema/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, poolMax: 6 }),
    /Out-of-range configuration for poolMax/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, poolMax: 0 }),
    /Out-of-range configuration for poolMax/
  );
  assert.throws(
    () => createDatabaseClient({ ...VALID_RUNTIME_CONFIG, password: 'offline_placeholder_do_not_use' }),
    /placeholder/
  );
  assert.throws(
    () => validateRuntimeDatabaseConfig({ ...VALID_RUNTIME_CONFIG, url: 'postgresql://x:y@127.0.0.1:5432/developer_cloud' }),
    /Raw connection strings are not permitted/
  );
});

test('rejects missing credentials, conflicting URLs, and invalid target settings without leaking secrets', () => {
  const secret = 'c'.repeat(64);
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_APP_PASSWORD: '' }),
    /Missing POSTGRES_APP_PASSWORD/
  );
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, DATABASE_URL: `postgresql://cloud_app:${secret}@127.0.0.1:5432/developer_cloud` }),
    (err: Error) => !err.message.includes(secret) && /Conflicting DATABASE_URL/.test(err.message)
  );
  assert.throws(
    () => loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_PORT: '9999' }),
    /Unexpected POSTGRES_PORT/
  );
  assert.throws(
    () => loadMigrationDatabaseConfig({ ...SAMPLE_MIGRATION_ENV, POSTGRES_MIGRATOR_PASSWORD: 'offline_placeholder_do_not_use' }),
    /placeholder/
  );
});

test('R2-01: DatabaseClient encapsulates raw pool and unverified PrismaClient; metrics are read-only numbers', async () => {
  const db = createDatabaseClient(VALID_RUNTIME_CONFIG);
  const record = db as unknown as Record<string, unknown>;

  assert.equal('pool' in record, false);
  assert.equal(record.pool, undefined);
  assert.equal('prisma' in record, false);
  assert.equal(record.prisma, undefined);
  assert.equal(db.isClosed, false);
  assert.equal(db.isIdentityVerified, false);

  const metrics = db.getPoolMetrics();
  assert.deepEqual(metrics, { totalCount: 0, idleCount: 0, waitingCount: 0 });
  assert.ok(Object.isFrozen(metrics));

  await Promise.all([db.close(), db.close(), db.close()]);
  assert.equal(db.isClosed, true);

  await assert.rejects(() => db.getVerifiedClient(), /DatabaseClient is closed/);
  await assert.rejects(() => db.verifyRuntimeIdentity(), /DatabaseClient is closed/);
});

test('R2-05: sanitizeDatabaseError redacts raw, URL-sensitive, percent-encoded, JSON-escaped, nested, and aggregated secrets', () => {
  const secret1 = 'Canary@Pass:1/2%3?4#5 café';
  const secret2 = 'Second#Secret?With:Chars/é';
  const enc1 = encodeURIComponent(secret1);
  const enc2 = encodeURIComponent(secret2);
  const hexSecret = 'e'.repeat(64);

  const inner = new Error(`{"password":"${secret1}","raw":"${hexSecret}"}`);
  const outer = new Error(
    `ECONNREFUSED postgresql://cloud_app:${enc1}@127.0.0.1:55432/developer_cloud and ${secret2} (${enc2})`,
    { cause: inner }
  );
  const agg = new AggregateError([outer, new Error(`fail ${secret1}`)], `Shutdown failed: ${secret2}`);

  const sanitized = sanitizeDatabaseError(agg, [secret1, secret2]);
  assert.ok(sanitized instanceof AggregateError);
  const e0 = sanitized.errors[0] as Error;
  const e1 = sanitized.errors[1] as Error;
  const combined = `${sanitized.message} | ${e0.message} | ${(e0.cause as Error).message} | ${e1.message}`;

  for (const forbidden of [secret1, secret2, enc1, enc2, hexSecret]) {
    assert.ok(!combined.includes(forbidden), `Leaked secret variant: ${forbidden}`);
  }
  assert.ok(combined.includes('ECONNREFUSED'), 'Non-sensitive diagnostic code must be preserved');
  assert.ok(combined.includes('postgresql://[REDACTED]'));
});

test('buildPostgresUrl URL-encodes credentials', () => {
  const cfg = loadRuntimeDatabaseConfig({ ...SAMPLE_RUNTIME_ENV, POSTGRES_APP_PASSWORD: 'p@ss:word/123' });
  const url = buildPostgresUrl(cfg);
  assert.ok(url.includes('p%40ss%3Aword%2F123'));
  assert.ok(url.endsWith('?schema=cloud'));
});
