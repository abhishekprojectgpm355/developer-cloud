import test from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  DEFAULT_ACQUIRE_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  DatabaseClient,
  DatabasePoolMetrics,
  RuntimeIdentity,
  VerifiedPrismaClient,
  sanitizeDatabaseError,
} from '@cloud/database';
import { AppModule } from '../app.module';
import { DatabaseService } from '../database/database.service';
import { HealthController } from '../health.controller';

function createMockDbClient(handlers: {
  getVerifiedClient?: () => Promise<VerifiedPrismaClient>;
  verifyRuntimeIdentity?: () => Promise<RuntimeIdentity>;
  close?: () => Promise<void>;
  isClosed?: () => boolean;
  isIdentityVerified?: () => boolean;
}): DatabaseClient {
  return {
    get isClosed(): boolean {
      return handlers.isClosed ? handlers.isClosed() : false;
    },
    get isIdentityVerified(): boolean {
      return handlers.isIdentityVerified ? handlers.isIdentityVerified() : true;
    },
    getPoolMetrics(): DatabasePoolMetrics {
      return { totalCount: 1, idleCount: 1, waitingCount: 0 };
    },
    async verifyRuntimeIdentity(): Promise<RuntimeIdentity> {
      if (handlers.verifyRuntimeIdentity) {
        return handlers.verifyRuntimeIdentity();
      }
      return {
        database: 'developer_cloud',
        sessionUser: 'cloud_app',
        currentUser: 'cloud_app',
        schema: 'cloud',
      };
    },
    async getVerifiedClient(): Promise<VerifiedPrismaClient> {
      if (handlers.getVerifiedClient) {
        return handlers.getVerifiedClient();
      }
      return {
        $queryRaw: async () => [{ '?column?': 1 }],
      } as unknown as VerifiedPrismaClient;
    },
    async close(): Promise<void> {
      if (handlers.close) {
        await handlers.close();
      }
    },
  };
}

function createMockRes(): { statusCode: number; status(code: number): unknown } {
  return {
    statusCode: 200,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

test('HEALTH-01/02/26: Liveness returns ok without calling DatabaseService', () => {
  let dbCalls = 0;
  const db = createMockDbClient({
    getVerifiedClient: async () => {
      dbCalls += 1;
      throw new Error('Should not be called');
    },
  });
  const svc = DatabaseService.createForTesting(db);
  const ctrl = new HealthController(svc);

  const body = ctrl.live();
  assert.deepEqual(body, { status: 'ok' });
  assert.equal(dbCalls, 0);
});

test('HEALTH-03/17/18/19: Readiness returns 200 and reuses singleton verified client with unchanged pool defaults', async () => {
  assert.equal(DEFAULT_POOL_MAX, 5);
  assert.equal(DEFAULT_ACQUIRE_TIMEOUT_MS, 5000);
  assert.equal(DEFAULT_IDLE_TIMEOUT_MS, 30000);

  let queryCount = 0;
  const singletonFacade = {
    $queryRaw: async () => {
      queryCount += 1;
      return [{ '?column?': 1 }];
    },
  } as unknown as VerifiedPrismaClient;

  const db = createMockDbClient({
    getVerifiedClient: async () => singletonFacade,
  });
  const svc = DatabaseService.createForTesting(db);
  const ctrl = new HealthController(svc);
  const res = createMockRes();

  const body = await ctrl.ready(res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(body, { status: 'ok', checks: { database: 'up' } });
  assert.equal(queryCount, 1);
});

test('HEALTH-04/05/06/20: Connection, auth, and identity failures return 503 with zero secret or internal leakage', async () => {
  const secret = 'Canary@Pass:1/2%3?4#5';
  const cases: Array<{ err: Error & { code?: string }; expectedCat: string }> = [
    { err: Object.assign(new Error(`connect ECONNREFUSED 127.0.0.1:5432 postgresql://cloud_app:${encodeURIComponent(secret)}@127.0.0.1:5432/developer_cloud`), { code: 'ECONNREFUSED' }), expectedCat: 'DB_UNAVAILABLE' },
    { err: Object.assign(new Error(`password authentication failed for user cloud_app ${secret}`), { code: '28P01' }), expectedCat: 'DB_AUTH_FAILED' },
    { err: new Error('Runtime identity mismatch: db=postgres'), expectedCat: 'DB_IDENTITY_REJECTED' },
  ];

  for (const c of cases) {
    const db = createMockDbClient({
      getVerifiedClient: async () => {
        throw c.err;
      },
    });
    const svc = DatabaseService.createForTesting(db);
    const ctrl = new HealthController(svc);
    const res = createMockRes();

    const check = await svc.checkReadiness(500);
    assert.equal(check.ready, false);
    assert.equal(check.category, c.expectedCat);

    const body = await ctrl.ready(res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(body, { status: 'not_ready', checks: { database: 'down' } });
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes(secret));
    assert.ok(!serialized.includes('cloud_app'));
    assert.ok(!serialized.includes('developer_cloud'));
    assert.ok(!serialized.includes('5432'));
  }
});

test('HEALTH-07/08/09/10/11/12/13: Deadline includes identity, coalesces concurrent probes, handles late resolve/reject with 0 unhandled rejections', async () => {
  let unhandledCount = 0;
  const onUnhandled = () => {
    unhandledCount += 1;
  };
  process.on('unhandledRejection', onUnhandled);

  try {
    // 1. Slow identity acquisition exceeding 50ms deadline + 10 concurrent probes share 1 op
    let initCalls = 0;
    let resolveLateSuccess!: (v: VerifiedPrismaClient) => void;
    const dbSuccess = createMockDbClient({
      getVerifiedClient: () => {
        initCalls += 1;
        if (initCalls > 1) {
          return Promise.resolve({ $queryRaw: async () => [{ ok: 1 }] } as unknown as VerifiedPrismaClient);
        }
        return new Promise<VerifiedPrismaClient>((resolve) => {
          resolveLateSuccess = resolve;
        });
      },
    });
    const svc1 = DatabaseService.createForTesting(dbSuccess);

    const results = await Promise.all(Array.from({ length: 10 }, () => svc1.checkReadiness(40)));
    assert.equal(initCalls, 1);
    for (const r of results) {
      assert.equal(r.ready, false);
      assert.equal(r.category, 'DB_TIMEOUT');
    }

    // Repeated probe AFTER first timeout while underlying op is still pending MUST reuse it (0 new ops!)
    assert.equal(svc1.hasOutstandingReadinessOperation(), true);
    const secondTimeout = await svc1.checkReadiness(20);
    assert.equal(secondTimeout.ready, false);
    assert.equal(secondTimeout.category, 'DB_TIMEOUT');
    assert.equal(initCalls, 1);
    assert.equal(svc1.getReadinessOperationCount(), 1);

    resolveLateSuccess({ $queryRaw: async () => [{ ok: 1 }] } as unknown as VerifiedPrismaClient);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(svc1.hasOutstandingReadinessOperation(), false);

    // Fresh probe after previous operation settled creates op #2 and succeeds
    const recovered = await svc1.checkReadiness(200);
    assert.equal(recovered.ready, true);
    assert.equal(svc1.getReadinessOperationCount(), 2);

    // 2. Late rejection after timeout produces 0 unhandled rejections
    let rejectLate!: (e: Error) => void;
    const dbReject = createMockDbClient({
      getVerifiedClient: () =>
        new Promise<VerifiedPrismaClient>((_, reject) => {
          rejectLate = reject;
        }),
    });
    const svc2 = DatabaseService.createForTesting(dbReject);
    const rTimeout = await svc2.checkReadiness(30);
    assert.equal(rTimeout.ready, false);
    assert.equal(rTimeout.category, 'DB_TIMEOUT');
    rejectLate(new Error('late boom'));
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(unhandledCount, 0);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('HEALTH-14/15/16: Transient recovery succeeds, permanent identity/closed failure stays 503, shutdown returns 503', async () => {
  let failTransient = true;
  const dbTransient = createMockDbClient({
    getVerifiedClient: async () => ({
      $queryRaw: async () => {
        if (failTransient) {
          throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
        }
        return [{ '?column?': 1 }];
      },
    }) as unknown as VerifiedPrismaClient,
  });
  const svc = DatabaseService.createForTesting(dbTransient);
  assert.equal((await svc.checkReadiness(200)).ready, false);
  failTransient = false;
  assert.equal((await svc.checkReadiness(200)).ready, true);

  // Shutdown returns 503 DB_SHUTTING_DOWN
  await svc.onModuleDestroy();
  const afterShutdown = await svc.checkReadiness(200);
  assert.equal(afterShutdown.ready, false);
  assert.equal(afterShutdown.category, 'DB_SHUTTING_DOWN');

  // Closed client remains fail-closed
  const closedDb = createMockDbClient({ isClosed: () => true });
  const closedSvc = DatabaseService.createForTesting(closedDb);
  const closedRes = await closedSvc.checkReadiness(200);
  assert.equal(closedRes.ready, false);
  assert.equal(closedRes.category, 'DB_SHUTTING_DOWN');
});

test('HEALTH-25: Bounded state-transition logging does not flood on repeated probes', async () => {
  const warns: string[] = [];
  const logs: string[] = [];
  const origWarn = Logger.prototype.warn;
  const origLog = Logger.prototype.log;
  Logger.prototype.warn = function (msg: unknown) {
    warns.push(String(msg));
  };
  Logger.prototype.log = function (msg: unknown) {
    logs.push(String(msg));
  };

  try {
    let down = true;
    const db = createMockDbClient({
      getVerifiedClient: async () => ({
        $queryRaw: async () => {
          if (down) throw Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' });
          return [{ ok: 1 }];
        },
      }) as unknown as VerifiedPrismaClient,
    });
    const svc = DatabaseService.createForTesting(db);

    for (let i = 0; i < 10; i++) await svc.checkReadiness(200);
    assert.equal(warns.length, 1);

    down = false;
    for (let i = 0; i < 10; i++) await svc.checkReadiness(200);
    assert.equal(logs.length, 1);
  } finally {
    Logger.prototype.warn = origWarn;
    Logger.prototype.log = origLog;
  }
});

test('HEALTH-21/22: Raw, encoded, nested, and AggregateError credential sanitization', () => {
  const secret = 'Canary@Secret/123?x=1';
  const enc = encodeURIComponent(secret);
  const inner = new Error(`postgresql://cloud_app:${enc}@127.0.0.1:5432/developer_cloud`);
  const agg = new AggregateError([new Error(`raw ${secret}`, { cause: inner })], `outer ${secret}`);
  const out = sanitizeDatabaseError(agg, [secret]);
  assert.ok(out instanceof AggregateError);
  const txt = `${out.message} ${(out.errors[0] as Error).message} ${((out.errors[0] as Error).cause as Error).message}`;
  assert.ok(!txt.includes(secret));
  assert.ok(!txt.includes(enc));
});

test('HEALTH-23/24: Real NestJS HTTP server serves /api/v1/health/live (200) and /api/v1/health/ready (503/200) with Cache-Control: no-store', async () => {
  const prevEnv = {
    POSTGRES_HOST: process.env.POSTGRES_HOST,
    POSTGRES_PORT: process.env.POSTGRES_PORT,
    POSTGRES_DB: process.env.POSTGRES_DB,
    POSTGRES_APP_USER: process.env.POSTGRES_APP_USER,
    POSTGRES_APP_PASSWORD: process.env.POSTGRES_APP_PASSWORD,
  };
  process.env.POSTGRES_HOST = '127.0.0.1';
  process.env.POSTGRES_PORT = '55432';
  process.env.POSTGRES_DB = 'developer_cloud';
  process.env.POSTGRES_APP_USER = 'cloud_app';
  process.env.POSTGRES_APP_PASSWORD = 'a'.repeat(64);

  let readyFlag = false;
  const mockSvc = DatabaseService.createForTesting(
    createMockDbClient({
      getVerifiedClient: async () => ({
        $queryRaw: async () => {
          if (!readyFlag) throw Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' });
          return [{ ok: 1 }];
        },
      }) as unknown as VerifiedPrismaClient,
    })
  );

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  // Replace DatabaseService readiness behavior via controller instance check or override
  const ctrl = app.get(HealthController);
  (ctrl as unknown as { databaseService: DatabaseService }).databaseService = mockSvc;

  await app.listen(0, '127.0.0.1');
  const addr = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/health`;

  try {
    const liveRes = await fetch(`${baseUrl}/live`);
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await liveRes.json(), { status: 'ok' });

    const r503 = await fetch(`${baseUrl}/ready`);
    assert.equal(r503.status, 503);
    assert.equal(r503.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r503.json(), { status: 'not_ready', checks: { database: 'down' } });

    readyFlag = true;
    await new Promise((resolve) => setTimeout(resolve, 1_050));
    const r200 = await fetch(`${baseUrl}/ready`);
    assert.equal(r200.status, 200);
    assert.equal(r200.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r200.json(), { status: 'ok', checks: { database: 'up' } });
  } finally {
    await app.close();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
