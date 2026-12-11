import { performance } from 'node:perf_hooks';

export async function probeHttpHealth(urlString, options = {}) {
  const { timeoutMs = 4000, expectedStatuses = [200, 503] } = options;
  const parsed = new URL(urlString);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    throw new Error(`Refusing non-loopback health probe URL: ${urlString}`);
  }

  const startedAt = performance.now();
  let resp;
  try {
    resp = await fetch(parsed, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new Error(
      `TRANSPORT_ERROR (${isTimeout ? 'TIMEOUT' : 'NETWORK'} after ${elapsedMs}ms): ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const body = await resp.text();
  const elapsedMs = Math.round(performance.now() - startedAt);
  const cacheControl = resp.headers.get('cache-control') || '';

  if (!expectedStatuses.includes(resp.status)) {
    throw new Error(`UNEXPECTED_STATUS ${resp.status} (expected ${expectedStatuses.join('/')}) after ${elapsedMs}ms`);
  }
  if (!body || body.trim().length === 0) {
    throw new Error(`EMPTY_BODY on HTTP ${resp.status} after ${elapsedMs}ms`);
  }

  let json;
  try {
    json = JSON.parse(body);
  } catch (err) {
    throw new Error(`MALFORMED_JSON on HTTP ${resp.status}: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    status: resp.status,
    body,
    json,
    cacheControl,
    elapsedMs,
  };
}

if (process.argv[1] && process.argv[1].endsWith('http-health-helper.mjs') && process.argv[2]) {
  const url = process.argv[2];
  const timeoutMs = process.argv[3] ? Number(process.argv[3]) : 4000;
  probeHttpHealth(url, { timeoutMs })
    .then((res) => {
      process.stdout.write(JSON.stringify(res));
    })
    .catch((err) => {
      process.stderr.write(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
