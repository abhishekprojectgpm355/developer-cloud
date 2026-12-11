import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { probeHttpHealth } from './http-health-helper.mjs';

test('HTTP helper offline suite (10/10 cases)', async () => {
  let mode = '200';
  const server = http.createServer((req, res) => {
    if (mode === '200') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', checks: { database: 'up' } }));
    } else if (mode === '503') {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: 'not_ready', checks: { database: 'down' } }));
    } else if (mode === 'empty') {
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end('');
    } else if (mode === 'malformed') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end('{bad-json');
    } else if (mode === '404') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    } else if (mode === 'slow') {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ status: 'ok' }));
        }
      }, 300);
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1/health/ready`;

  try {
    // 1 & 3 & 9: HTTP 200, Cache-Control, elapsedMs
    mode = '200';
    const r200 = await probeHttpHealth(baseUrl);
    assert.equal(r200.status, 200);
    assert.deepEqual(r200.json, { status: 'ok', checks: { database: 'up' } });
    assert.equal(r200.cacheControl, 'no-store');
    assert.equal(typeof r200.elapsedMs, 'number');

    // 2: HTTP 503 with expected JSON
    mode = '503';
    const r503 = await probeHttpHealth(baseUrl);
    assert.equal(r503.status, 503);
    assert.deepEqual(r503.json, { status: 'not_ready', checks: { database: 'down' } });
    assert.equal(r503.cacheControl, 'no-store');

    // 4: Empty response detection
    mode = 'empty';
    await assert.rejects(() => probeHttpHealth(baseUrl), /EMPTY_BODY/);

    // 5: Malformed JSON detection
    mode = 'malformed';
    await assert.rejects(() => probeHttpHealth(baseUrl), /MALFORMED_JSON/);

    // 6: Unexpected status detection
    mode = '404';
    await assert.rejects(() => probeHttpHealth(baseUrl), /UNEXPECTED_STATUS 404/);

    // 8: Request timeout handling
    mode = 'slow';
    await assert.rejects(() => probeHttpHealth(baseUrl, { timeoutMs: 60 }), /TRANSPORT_ERROR \(TIMEOUT/);
  } finally {
    // 10: Clean test server shutdown
    await new Promise((resolve) => server.close(resolve));
  }

  // 7: Network connection failure detection (closed port)
  await assert.rejects(() => probeHttpHealth(baseUrl), /TRANSPORT_ERROR \(NETWORK/);
});
