const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { NestFactory } = require(path.resolve(__dirname, '../../../../apps/api/node_modules/@nestjs/core'));
const { AppModule } = require(path.resolve(__dirname, '../../../../apps/api/dist/app.module'));
const { DatabaseService } = require(path.resolve(__dirname, '../../../../apps/api/dist/database/database.service'));
const { HealthController } = require(path.resolve(__dirname, '../../../../apps/api/dist/health.controller'));
const { PrismaClient: FixturePrismaClient } = require('../../dist/generated/prisma-fixture/client');
const { loadRuntimeDatabaseConfig, buildPostgresUrl, createDatabaseClient } = require('../../dist/index');

async function main() {
  const runtimeCfg = loadRuntimeDatabaseConfig(process.env);
  const appUrl = buildPostgresUrl(runtimeCfg);
  const migratorPass = process.env.TEST_MIGRATOR_PASSWORD;
  const bootstrapPass = process.env.TEST_BOOTSTRAP_PASSWORD;
  assert.ok(migratorPass && bootstrapPass, 'Test helper passwords required');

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

  // 1. Fixture CRUD, unique constraint, parameterization, transactions (cloud_app)
  console.log('--- 1. Fixture PrismaClient (cloud_app) CRUD & Transactions ---');
  const appPool = new Pool({
    connectionString: appUrl,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    options: '-c search_path=cloud',
  });
  const adapter = new PrismaPg(appPool, { schema: 'cloud' });
  const fixturePrisma = new FixturePrismaClient({ adapter });

  const idRows = await fixturePrisma.$queryRaw`
    SELECT current_database() AS db, session_user AS su, current_user AS cu, current_schema() AS sc
  `;
  assert.strictEqual(idRows[0].db, 'developer_cloud');
  assert.strictEqual(idRows[0].su, 'cloud_app');
  assert.strictEqual(idRows[0].cu, 'cloud_app');
  assert.strictEqual(idRows[0].sc, 'cloud');

  const created = await fixturePrisma.prismaIntegrationFixture.create({
    data: { code: 'FIX-001', label: 'initial-label' },
  });
  assert.ok(created.id);

  const readBack = await fixturePrisma.prismaIntegrationFixture.findUnique({
    where: { code: 'FIX-001' },
  });
  assert.strictEqual(readBack.label, 'initial-label');

  const updated = await fixturePrisma.prismaIntegrationFixture.update({
    where: { id: created.id },
    data: { label: 'updated-label' },
  });
  assert.strictEqual(updated.label, 'updated-label');

  // Unique constraint enforcement (P2002)
  await assert.rejects(
    () => fixturePrisma.prismaIntegrationFixture.create({ data: { code: 'FIX-001', label: 'dup' } }),
    (err) => err && err.code === 'P2002'
  );

  // Parameterized query safety (SQL-like string stored as data)
  const sqlInjectionPayload = "x'; DROP TABLE cloud.prisma_integration_fixture; --";
  const paramRow = await fixturePrisma.prismaIntegrationFixture.create({
    data: { code: 'FIX-PARAM', label: sqlInjectionPayload },
  });
  const paramRead = await fixturePrisma.prismaIntegrationFixture.findUnique({
    where: { id: paramRow.id },
  });
  assert.strictEqual(paramRead.label, sqlInjectionPayload);

  // R2-L02: Native PrismaPromise deferred construction & array $transaction commit/rollback
  const deferredOp1 = fixturePrisma.prismaIntegrationFixture.create({
    data: { code: 'FIX-ARR-1', label: 'array-tx-1' },
  });
  const deferredOp2 = fixturePrisma.prismaIntegrationFixture.findUnique({
    where: { code: 'FIX-ARR-1' },
  });
  // Confirm deferred construction did NOT prematurely persist
  assert.strictEqual(
    await fixturePrisma.prismaIntegrationFixture.findUnique({ where: { code: 'FIX-ARR-1' } }),
    null,
    'Deferred PrismaPromise must not execute before await/$transaction'
  );
  const arrCommitRes = await fixturePrisma.$transaction([deferredOp1, deferredOp2]);
  assert.strictEqual(arrCommitRes[0].code, 'FIX-ARR-1');
  assert.strictEqual(arrCommitRes[1].code, 'FIX-ARR-1');

  // Array $transaction rollback on later operation failure (P2002)
  await assert.rejects(
    () =>
      fixturePrisma.$transaction([
        fixturePrisma.prismaIntegrationFixture.create({ data: { code: 'FIX-ARR-ROLLBACK', label: 'should-rollback' } }),
        fixturePrisma.prismaIntegrationFixture.create({ data: { code: 'FIX-ARR-1', label: 'dup-fail' } }),
      ]),
    (err) => err && err.code === 'P2002'
  );
  assert.strictEqual(
    await fixturePrisma.prismaIntegrationFixture.findUnique({ where: { code: 'FIX-ARR-ROLLBACK' } }),
    null,
    'Array transaction rollback failed: earlier operation persisted!'
  );

  // Transaction commit
  await fixturePrisma.$transaction(async (tx) => {
    await tx.prismaIntegrationFixture.create({ data: { code: 'FIX-TX-OK', label: 'committed' } });
  });
  assert.ok(await fixturePrisma.prismaIntegrationFixture.findUnique({ where: { code: 'FIX-TX-OK' } }));

  // Transaction rollback
  await assert.rejects(
    () =>
      fixturePrisma.$transaction(async (tx) => {
        await tx.prismaIntegrationFixture.create({ data: { code: 'FIX-TX-ROLLBACK', label: 'rolled-back' } });
        throw new Error('INTENTIONAL_TX_ROLLBACK');
      }),
    /INTENTIONAL_TX_ROLLBACK/
  );
  assert.strictEqual(
    await fixturePrisma.prismaIntegrationFixture.findUnique({ where: { code: 'FIX-TX-ROLLBACK' } }),
    null
  );

  await fixturePrisma.prismaIntegrationFixture.deleteMany({});
  await fixturePrisma.$disconnect();
  await appPool.end();
  console.log('PASS: Fixture CRUD, P2002, parameterization, commit, rollback, and disconnect');

  // 2. Runtime & Migrator negative security checks (actual SQLSTATE 42501 / 0A000)
  console.log('--- 2. Runtime & Migrator SQLSTATE Security Matrix ---');
  const rawAppPool = new Pool({ connectionString: appUrl, max: 2, options: '-c search_path=cloud' });
  try {
    // Positive control
    const pos = await rawAppPool.query('SELECT current_user');
    assert.strictEqual(pos.rows[0].current_user, 'cloud_app');

    const deniedOps = [
      'CREATE TABLE cloud.__bad_tbl (id int)',
      'ALTER TABLE cloud.prisma_integration_fixture ADD COLUMN x int',
      'DROP TABLE cloud.prisma_integration_fixture',
      'TRUNCATE TABLE cloud.prisma_integration_fixture',
      'CREATE SCHEMA __bad_schema',
      'CREATE TEMP TABLE __bad_temp (id int)',
      'CREATE ROLE __bad_role',
      'CREATE DATABASE __bad_db',
      'SELECT * FROM cloud._prisma_migrations',
      "INSERT INTO cloud._prisma_migrations (id, checksum, migration_name) VALUES ('x','y','z')",
      'SET ROLE cloud_migrator',
      'SET ROLE cloud_bootstrap',
    ];
    for (const sql of deniedOps) {
      await assert.rejects(
        () => rawAppPool.query(sql),
        (err) => err && (err.code === '42501' || err.code === '0A000'),
        `Expected 42501/0A000 for: ${sql}`
      );
    }
  } finally {
    await rawAppPool.end();
  }

  const migPool = new Pool({
    host: '127.0.0.1',
    port: 55432,
    database: 'developer_cloud',
    user: 'cloud_migrator',
    password: migratorPass,
    max: 2,
    options: '-c search_path=cloud',
  });
  try {
    await migPool.query('CREATE TABLE cloud.__mig_probe (id int)');
    await migPool.query('ALTER TABLE cloud.__mig_probe ADD COLUMN note text');
    await migPool.query('DROP TABLE cloud.__mig_probe');
    for (const sql of ['CREATE DATABASE __mig_bad_db', 'CREATE ROLE __mig_bad_role', 'SET ROLE cloud_bootstrap']) {
      await assert.rejects(
        () => migPool.query(sql),
        (err) => err && err.code === '42501',
        `Expected 42501 for migrator: ${sql}`
      );
    }
  } finally {
    await migPool.end();
  }
  console.log('PASS: Runtime (12/12) and Migrator (3/3) SQLSTATE security checks');

  // 3. NestJS AppModule integration, pool bounds, timeout, and graceful shutdown
  console.log('--- 3. NestJS AppModule, Pool Bounds, Timeout & Shutdown ---');
  for (let cycle = 1; cycle <= 2; cycle++) {
    const app = await NestFactory.create(AppModule, { logger: false });
    app.enableShutdownHooks();
    const dbService1 = app.get(DatabaseService);
    const dbService2 = app.get(DatabaseService);
    assert.strictEqual(dbService1, dbService2, 'Expected single DatabaseService instance per API process');

    const healthCtrl = app.get(HealthController);
    assert.deepStrictEqual(healthCtrl.live(), { status: 'ok' });

    // Concurrent queries (8 concurrent -> bounded to max 5 connections)
    const verifiedClient = await dbService1.getVerifiedClient();
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        verifiedClient.$queryRaw`SELECT pg_sleep(0.15)::text AS slept, current_user AS cu`
      )
    );
    assert.strictEqual(results.length, 8);

    const metrics = dbService1.getPoolMetrics();
    assert.ok(metrics.totalCount <= 5 && metrics.totalCount >= 1, `Unexpected pool metrics totalCount: ${metrics.totalCount}`);

    const monMaxCnt = getCloudAppConnectionCount();
    assert.ok(monMaxCnt <= 5 && monMaxCnt >= 1, `Unexpected cloud_app count: ${monMaxCnt}`);

    // Connection release after failed query
    await assert.rejects(() => verifiedClient.$queryRaw`SELECT * FROM cloud.__nonexistent_table_xyz`);
    const afterErr = await verifiedClient.$queryRaw`SELECT 1 AS ok`;
    assert.strictEqual(afterErr[0].ok, 1);

    await app.close();

    const monAfterCloseCnt = getCloudAppConnectionCount();
    assert.strictEqual(monAfterCloseCnt, 0, `Expected 0 cloud_app connections after close (cycle ${cycle})`);
  }

  // Connection acquisition timeout test (hold 5 connections, 6th times out within 500ms)
  const timeoutPool = new Pool({
    connectionString: appUrl,
    max: 5,
    connectionTimeoutMillis: 500,
    idleTimeoutMillis: 30000,
  });
  try {
    const heldClients = await Promise.all(Array.from({ length: 5 }, () => timeoutPool.connect()));
    try {
      await assert.rejects(
        () => timeoutPool.connect(),
        (err) => err && /timeout|exceeded/i.test(err.message),
        'Expected pool acquisition timeout when all 5 connections are held'
      );
    } finally {
      heldClients.forEach((c) => c.release());
    }
  } finally {
    await timeoutPool.end();
  }

  // R2-01 & R2-02 & R2-05 live DatabaseClient verification
  console.log('--- 4. R2-01/R2-02/R2-05 Live DatabaseClient Identity, Encapsulation & Shutdown ---');
  const liveDb = createDatabaseClient(runtimeCfg);
  assert.strictEqual(liveDb.isIdentityVerified, false);
  assert.strictEqual(liveDb.pool, undefined);
  assert.strictEqual(liveDb.prisma, undefined);

  const [vc1, vc2, id1] = await Promise.all([
    liveDb.getVerifiedClient(),
    liveDb.getVerifiedClient(),
    liveDb.verifyRuntimeIdentity(),
  ]);
  assert.strictEqual(vc1, vc2);
  assert.strictEqual(id1.currentUser, 'cloud_app');
  assert.strictEqual(liveDb.isIdentityVerified, true);
  assert.strictEqual(vc1.$extends, undefined);
  assert.strictEqual(vc1.$queryRawUnsafe, undefined);
  assert.strictEqual(vc1.$executeRawUnsafe, undefined);

  const r2Check = await vc1.$queryRaw`SELECT current_user::text AS cu, current_database()::text AS db`;
  assert.strictEqual(r2Check[0].cu, 'cloud_app');
  assert.strictEqual(r2Check[0].db, 'developer_cloud');

  // R2-L01: Capture references before shutdown, then close concurrently
  const capturedQueryRaw = vc1.$queryRaw;
  const capturedTx = vc1.$transaction;
  assert.strictEqual(typeof capturedQueryRaw, 'function');
  assert.strictEqual(typeof capturedTx, 'function');

  await Promise.all([liveDb.close(), liveDb.close()]);
  assert.strictEqual(liveDb.isClosed, true);
  await assert.rejects(() => liveDb.getVerifiedClient(), /DatabaseClient is closed/);
  await assert.rejects(() => capturedQueryRaw`SELECT 1`, /closed|ended|pool/i);
  assert.strictEqual(getCloudAppConnectionCount(), 0, 'Expected 0 connections after liveDb.close()');

  // R2-L03: Shutdown during initialization race (bounded 3 iterations)
  const raceIterations = 3;
  for (let i = 0; i < raceIterations; i++) {
    const raceDb = createDatabaseClient(runtimeCfg);
    const raceInit = raceDb.getVerifiedClient();
    const raceClose = raceDb.close();
    await assert.rejects(
      () => raceInit,
      /DatabaseClient is closed|Cannot use a pool after calling end on the pool/
    );
    await raceClose;
    await Promise.all([raceDb.close(), raceDb.close()]);
    assert.strictEqual(raceDb.isClosed, true);
    assert.strictEqual(raceDb.isIdentityVerified, false);
    await assert.rejects(() => raceDb.getVerifiedClient(), /DatabaseClient is closed/);
    assert.strictEqual(getCloudAppConnectionCount(), 0, `Expected 0 connections after init/close race (iter ${i + 1})`);
  }
  console.log(`PASS: R2-L03 shutdown-during-init race verified (${raceIterations} iterations, 0 leaked connections)`);

  const badSecret = 'WrongTestSecret987654321';
  const badDb = createDatabaseClient({ ...runtimeCfg, password: badSecret });
  await assert.rejects(
    () => badDb.getVerifiedClient(),
    (err) => err && !err.message.includes(badSecret)
  );
  assert.strictEqual(badDb.isIdentityVerified, false);
  assert.strictEqual(badDb.isClosed, true);
  await assert.rejects(() => badDb.getVerifiedClient(), /DatabaseClient is closed/);

  console.log('PASS: NestJS AppModule, pool bounds (<=5), acquisition timeout, R2-01/R2-02/R2-05, and 2x graceful shutdown (0 idle leaks)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
