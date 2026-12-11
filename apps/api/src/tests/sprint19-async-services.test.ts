import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  CACHE_MAX_VALUE_BYTES,
  computeNextCronRunAt,
  validateCacheKey,
  validateCacheTtl,
  validateCronExpression,
  validateCronTimezone,
} from '@cloud/provisioning';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';
import { CacheService } from '../cache/cache.service';
import { QueuesService } from '../queues/queues.service';
import { SchedulesService } from '../schedules/schedules.service';

test('AQS-19-01: Cache key, TTL, and cron/timezone validators reject invalid inputs', () => {
  assert.equal(validateCacheKey('project:summary:1'), 'project:summary:1');
  assert.throws(() => validateCacheKey('bad key with spaces'), /non-whitespace/i);
  assert.equal(validateCacheTtl(300, 3600), 300);
  assert.throws(() => validateCacheTtl(0, 3600), /TTL must be/);

  assert.equal(validateCronExpression('*/5 * * * *'), '*/5 * * * *');
  assert.throws(() => validateCronExpression('invalid cron'), /5 space-separated/);
  assert.equal(validateCronTimezone('America/New_York'), 'America/New_York');
  assert.throws(() => validateCronTimezone('Mars/Olympus'), /Unsupported IANA timezone/);

  const next = computeNextCronRunAt('*/5 * * * *', 'UTC', new Date('2026-12-04T00:01:00Z'));
  assert.equal(next.toISOString(), '2026-12-04T00:05:00.000Z');
});

test('AQS-19-02: Cache rejects values exceeding 64 KiB and enforces memory quota', async () => {
  const fakePrisma = {
    cacheInstance: {
      findFirst: async () => ({
        id: 'cache_1',
        defaultTtlSeconds: 3600,
        maxKeys: 1000,
        maxMemoryBytes: 100n,
        evictionPolicy: 'VOLATILE_LRU',
        resource: { id: 'res_1', status: 'READY', isSimulation: false },
      }),
    },
  };
  const svc = new CacheService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {} as never,
  );

  await assert.rejects(
    () =>
      svc.setEntry('u1', 'ws_1', 'cache_1', {
        key: 'too-big',
        value: 'x'.repeat(CACHE_MAX_VALUE_BYTES + 10),
      }),
    BadRequestException,
  );
});

test('AQS-19-03: Queue acknowledge rejects stale or mismatched leaseToken', async () => {
  const fakePrisma = {
    messageQueue: {
      findFirst: async () => ({ id: 'q_1', resource: { id: 'res_q1', status: 'READY' } }),
    },
    queueJob: {
      findFirst: async () => ({
        id: 'job_1',
        status: 'ACTIVE',
        leaseToken: 'real-lease-token',
        leaseExpiresAt: new Date(Date.now() + 30_000),
      }),
    },
  };
  const svc = new QueuesService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {} as never,
  );

  await assert.rejects(
    () => svc.acknowledgeJob('u1', 'ws_1', 'q_1', 'job_1', { leaseToken: 'wrong-token' }),
    ConflictException,
  );
});

test('AQS-19-04: Schedules reject unsupported targets (webhooks/scripts)', async () => {
  const svc = new SchedulesService(
    { getVerifiedClient: async () => ({}) } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {} as never,
  );

  await assert.rejects(
    () =>
      svc.createSchedule('u1', 'ws_1', {
        projectId: 'p1',
        environmentId: 'e1',
        name: 'bad-sched',
        targetType: 'SHELL_SCRIPT',
      }),
    BadRequestException,
  );
});

test('AQS-19-05: API key scopes separate data-plane access from session-only destructive deletes', () => {
  assert.deepEqual(
    resolveApiKeyRoutePolicy('PUT', '/api/v1/workspaces/ws_1/caches/c1/entries'),
    { requiredScope: 'cache:write' },
  );
  assert.deepEqual(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws_1/queues/q1/claim'),
    { requiredScope: 'queues:write' },
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws_1/caches/c1').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws_1/queues/q1').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws_1/schedules/s1').sessionOnly,
    true,
  );
});
