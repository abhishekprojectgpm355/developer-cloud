const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { NestFactory } = require(path.resolve(__dirname, '../../../../apps/api/node_modules/@nestjs/core'));
const { AppModule } = require(path.resolve(__dirname, '../../../../apps/api/dist/app.module'));
const { DatabaseService } = require(path.resolve(__dirname, '../../../../apps/api/dist/database/database.service'));
const { HealthController } = require(path.resolve(__dirname, '../../../../apps/api/dist/health.controller'));
const { loadRuntimeDatabaseConfig, createDatabaseClient } = require('../../dist/index');

function getCloudAppConnectionCount() {
  const out = execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'developer-cloud-prisma-test-postgres-1',
      'sh',
      '-c',
      'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud',
    ],
    {
      input: "SELECT COUNT(*) FROM pg_stat_activity WHERE datname = 'developer_cloud' AND usename = 'cloud_app';\n",
      encoding: 'utf8',
    }
  );
  return Number(out.trim());
}

function runBootstrapSql(sql) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'developer-cloud-prisma-test-postgres-1',
      'sh',
      '-c',
      'export PGPASSWORD=$POSTGRES_PASSWORD; exec psql -X -w -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud',
    ],
    { input: `${sql}\n`, encoding: 'utf8' }
  ).trim();
}

async function main() {
  const runtimeCfg = loadRuntimeDatabaseConfig(process.env);

  console.log('--- LIVE-07: Actual Authenticated Wrong-Identity Rejection ---');
  const mismatchDb = createDatabaseClient(runtimeCfg);
  try {
    runBootstrapSql('ALTER SCHEMA cloud RENAME TO cloud_hidden;');
    await assert.rejects(
      () => mismatchDb.getVerifiedClient(),
      /Runtime identity mismatch/
    );
    assert.strictEqual(mismatchDb.isIdentityVerified, false);
    assert.strictEqual(mismatchDb.isClosed, true, 'Identity mismatch must permanently fail closed');
  } finally {
    runBootstrapSql('ALTER SCHEMA cloud_hidden RENAME TO cloud;');
    await mismatchDb.close().catch(() => undefined);
  }
  assert.strictEqual(getCloudAppConnectionCount(), 0, 'Expected 0 connections after LIVE-07');
  console.log('PASS: LIVE-07 actual authenticated wrong-identity (schema=public) rejected and failed closed');

  console.log('--- LIVE-08 & LIVE-10: Actual Query Timeout (pg_sleep) & Repeated Timeout Coalescing ---');
  const timeoutDb = createDatabaseClient(runtimeCfg);
  const realVc = await timeoutDb.getVerifiedClient();
  let slowCalls = 0;
  const faultClient = {
    isClosed: false,
    isIdentityVerified: true,
    getPoolMetrics: () => timeoutDb.getPoolMetrics(),
    verifyRuntimeIdentity: () => timeoutDb.verifyRuntimeIdentity(),
    close: () => timeoutDb.close(),
    getVerifiedClient: async () => ({
      $queryRaw: async () => {
        slowCalls += 1;
        return realVc.$queryRaw`SELECT pg_sleep(0.8)::text AS slept`;
      },
    }),
  };
  const timeoutSvc = DatabaseService.createForTesting(faultClient);
  const t0 = Date.now();
  const rTimeout1 = await timeoutSvc.checkReadiness(250);
  const d1 = Date.now() - t0;
  assert.strictEqual(rTimeout1.ready, false);
  assert.strictEqual(rTimeout1.category, 'DB_TIMEOUT');
  assert.ok(d1 < 600, `Expected bounded HTTP deadline ~250ms, got ${d1}ms`);
  assert.strictEqual(timeoutSvc.hasOutstandingReadinessOperation(), true);

  // Repeated probe after first timeout while pg_sleep(0.8) is still running -> 0 new DB ops!
  const rTimeout2 = await timeoutSvc.checkReadiness(100);
  assert.strictEqual(rTimeout2.ready, false);
  assert.strictEqual(rTimeout2.category, 'DB_TIMEOUT');
  assert.strictEqual(slowCalls, 1, 'Repeated timeout probe must reuse single outstanding DB operation');
  assert.strictEqual(timeoutSvc.getReadinessOperationCount(), 1);

  // Wait for pg_sleep(0.8) to settle, then verify recovery
  await new Promise((r) => setTimeout(r, 700));
  assert.strictEqual(timeoutSvc.hasOutstandingReadinessOperation(), false);
  await timeoutDb.close();
  console.log(`PASS: LIVE-08/10 actual query timeout (${d1}ms) and repeated-timeout coalescing (slowCalls=1)`);

  console.log('--- LIVE-09: Pool Exhaustion (max=5) & Recovery ---');
  const poolDb = createDatabaseClient(runtimeCfg);
  const poolVc = await poolDb.getVerifiedClient();
  const poolSvc = DatabaseService.createForTesting(poolDb);
  const blockers = Array.from({ length: 5 }, () => poolVc.$queryRaw`SELECT pg_sleep(0.6)::text`);
  const blockerPromise = Promise.all(blockers);
  await new Promise((r) => setTimeout(r, 50));
  const exhaustRes = await poolSvc.checkReadiness(150);
  assert.strictEqual(exhaustRes.ready, false);
  assert.strictEqual(exhaustRes.category, 'DB_TIMEOUT');
  assert.ok(poolDb.getPoolMetrics().totalCount <= 5);
  await blockerPromise;
  const postExhaust = await poolSvc.checkReadiness(2000);
  assert.strictEqual(postExhaust.ready, true);
  await poolDb.close();
  assert.strictEqual(getCloudAppConnectionCount(), 0);
  console.log('PASS: LIVE-09 pool exhaustion (5/5 held -> 503, recovered -> 200, 0 leaks)');

  console.log('--- LIVE-11: Graceful NestJS AppModule Shutdown ---');
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  const svc = app.get(DatabaseService);
  const ctrl = app.get(HealthController);
  assert.deepStrictEqual(ctrl.live(), { status: 'ok' });
  const rOk = await svc.checkReadiness(2000);
  assert.strictEqual(rOk.ready, true);
  await app.close();
  const rAfterClose = await svc.checkReadiness(2000);
  assert.strictEqual(rAfterClose.ready, false);
  assert.strictEqual(rAfterClose.category, 'DB_SHUTTING_DOWN');
  assert.strictEqual(getCloudAppConnectionCount(), 0, 'Expected 0 cloud_app connections after app.close()');
  console.log('PASS: LIVE-11 graceful NestJS shutdown (DB_SHUTTING_DOWN, 0 leaked sessions)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
