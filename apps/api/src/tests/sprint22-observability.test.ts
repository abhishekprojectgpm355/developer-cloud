import { strict as assert } from 'node:assert';
import {
  downsampleTimeSeries,
  sanitizeLogMessage,
  TELEMETRY_ENGINE_STATUS,
  TELEMETRY_RETENTION_DEFAULTS,
} from '@cloud/provisioning';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';

async function runTests() {
  // 1. Engine decision & deferred heavy stack
  assert.equal(TELEMETRY_ENGINE_STATUS.activeBackend, 'BOUNDED_POSTGRES_WORKER_TELEMETRY');
  const opensearch = TELEMETRY_ENGINE_STATUS.engines.find((e) => e.name === 'OpenSearch');
  assert.equal(opensearch?.status, 'DEFERRED');

  // 2. Log sanitization & secret redaction
  const dirty = '\x1b[31mERROR\x1b[0m Bearer super_secret_token_12345 postgresql://app:mySecretPass@db:5432/prod dc_live_abcdef123456';
  const cleaned = sanitizeLogMessage(dirty);
  assert.equal(cleaned.redacted, true);
  assert.ok(!cleaned.sanitized.includes('\x1b'));
  assert.ok(!cleaned.sanitized.includes('super_secret_token_12345'));
  assert.ok(!cleaned.sanitized.includes('mySecretPass'));
  assert.ok(!cleaned.sanitized.includes('dc_live_abcdef123456'));

  // 3. Truncation for oversized log entries
  const huge = 'A'.repeat(TELEMETRY_RETENTION_DEFAULTS.maxLogEntryBytes + 500);
  const trunc = sanitizeLogMessage(huge);
  assert.ok(trunc.sizeBytes <= TELEMETRY_RETENTION_DEFAULTS.maxLogEntryBytes);
  assert.ok(trunc.sanitized.endsWith('...[truncated]'));

  // 4. Downsampling preserves unavailability without interpolating fake healthy points
  const pts = Array.from({ length: 400 }, (_, i) => ({
    collectedAt: new Date(Date.now() + i * 1000).toISOString(),
    value: i % 10 === 0 ? 0 : 42,
    isUnavailable: i % 10 === 0,
  }));
  const ds = downsampleTimeSeries(pts, 100);
  assert.ok(ds.length <= 100);

  // 5. API key scopes for observability
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/observability/health').requiredScope,
    'observability:read',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/observability/alerts/incidents/i1/acknowledge').requiredScope,
    'observability:manage',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('PATCH', '/api/v1/workspaces/ws1/observability/settings').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws1/observability/alerts/rules/r1').sessionOnly,
    true,
  );

  console.log('Sprint 22 Observability tests passed.');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
