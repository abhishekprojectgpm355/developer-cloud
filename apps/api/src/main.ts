import 'reflect-metadata';
import * as http from 'node:http';
import { BlockList, isIP } from 'node:net';
import { pipeline } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { assertProductionReleaseConfig } from './config/production-guard';
import { getGatewayHeaders } from './gateway-headers';
import { resolveGatewayTarget } from './gateway-target';
import { createGatewayRateLimiter } from './gateway-rate-limit';

interface RequestWithBody extends IncomingMessage {
  originalUrl?: string;
  body?: unknown;
  rawBody?: Buffer;
}

const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MiB strict cap on streamed/chunked JSON requests

async function bootstrap(): Promise<void> {
  assertProductionReleaseConfig();
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use((req: RequestWithBody, res: ServerResponse, next: (err?: unknown) => void) => {
    req.on('error', () => {});
    const targetUrl = req.originalUrl ?? req.url ?? '';
    const method = (req.method ?? 'GET').toUpperCase();
    const authRequest = /^\/api\/v1\/auth(?:[/?]|$)/i.test(targetUrl);
    if (method === 'GET' || method === 'HEAD') {
      next();
      return;
    }
    const contentType = req.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
    const jsonRequest = !!contentType && /^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)$/.test(contentType);
    if (!authRequest && !jsonRequest) {
      next();
      return;
    }
    const limit = authRequest ? 64 * 1024 : MAX_JSON_BODY_BYTES;
    const rejectOversizeBody = () => {
      res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({ message: 'Request body exceeds the allowed size.' }));
    };
    if (Number(req.headers['content-length']) > limit) {
      rejectOversizeBody();
      return;
    }
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > limit) {
        aborted = true;
        chunks.length = 0;
        rejectOversizeBody();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      try {
        const rawBuf = Buffer.concat(chunks);
        req.rawBody = rawBuf;
        const raw = rawBuf.toString('utf8').trim();
        req.body = authRequest ? rawBuf.toString('utf8') : raw.length > 0 ? JSON.parse(raw) : {};
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ message: 'Invalid JSON request body.' }));
        return;
      }
      next();
    });
    req.once('aborted', () => {
      aborted = true;
      chunks.length = 0;
    });
    req.on('error', (err) => {
      if (!aborted) next(err);
    });
  });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  const rawPort = process.env.API_PORT;
  let port = 4000;
  if (rawPort !== undefined && rawPort !== '') {
    if (!/^\d+$/.test(rawPort)) {
      throw new Error('Invalid API_PORT.');
    }
    const parsed = Number(rawPort);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      throw new Error('Out-of-range API_PORT.');
    }
    port = parsed;
  }
  const bindHost = process.env.API_HOST?.trim() || '127.0.0.1';
  await app.listen(port, bindHost);
  const httpServer = app.getHttpServer() as http.Server;
  httpServer.on('request', (req: IncomingMessage) => {
    req.on('error', () => {});
  });
  startScopedServiceGateway(port);
}

const ALLOWED_GATEWAY_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'DELETE']);
const gatewayNetworks = new BlockList();
gatewayNetworks.addAddress('127.0.0.1');
gatewayNetworks.addSubnet('10.0.0.0', 8);
gatewayNetworks.addSubnet('172.16.0.0', 12);
gatewayNetworks.addSubnet('192.168.0.0', 16);
gatewayNetworks.addAddress('::1', 'ipv6');
gatewayNetworks.addSubnet('fd00::', 8, 'ipv6');
gatewayNetworks.addSubnet('fe80::', 10, 'ipv6');

function isPermittedGatewayRemote(addr: string | undefined): boolean {
  if (!addr) return false;
  const ip = addr.replace(/^::ffff:/i, '');
  const family = isIP(ip);
  return family !== 0 && gatewayNetworks.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

const GATEWAY_RATE_WINDOW_MS = 10_000;
const GATEWAY_RATE_MAX = 180;
const GATEWAY_MAX_RATE_ENTRIES = 10_000;
const GATEWAY_MAX_BODY_BYTES = 15 * 1024 * 1024;
const GATEWAY_UPSTREAM_TIMEOUT_MS = 25_000;
const checkGatewayRateLimit = createGatewayRateLimiter(
  GATEWAY_RATE_WINDOW_MS,
  GATEWAY_RATE_MAX,
  GATEWAY_MAX_RATE_ENTRIES,
);

function startScopedServiceGateway(apiPort: number): void {
  const gatewayPort = Number(process.env.SERVICE_GATEWAY_PORT || 4005);
  if (!Number.isInteger(gatewayPort) || gatewayPort < 1 || gatewayPort > 65535) return;
  const production = process.env.PLATFORM_RELEASE_MODE === 'production' || process.env.NODE_ENV === 'production';
  const oidcPort = Number(process.env.KEYCLOAK_PORT || 8080);
  const gw = http.createServer((req, res) => {
    const remoteIp = (req.socket.remoteAddress ?? '').replace(/^::ffff:/i, '');
    if (!isPermittedGatewayRemote(req.socket.remoteAddress)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'SERVICE_GATEWAY_FORBIDDEN', message: 'Source address not permitted.' }));
      return;
    }
    if (!checkGatewayRateLimit(remoteIp || 'unknown')) {
      res.statusCode = 429;
      res.setHeader('Retry-After', '10');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'RATE_LIMITED', message: 'ServiceGateway rate limit exceeded.' }));
      return;
    }
    const method = (req.method ?? 'GET').toUpperCase();
    if (!ALLOWED_GATEWAY_METHODS.has(method)) {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'METHOD_NOT_ALLOWED', message: 'HTTP method not permitted.' }));
      return;
    }
    const contentLength = Number(req.headers['content-length'] ?? '0');
    if (Number.isFinite(contentLength) && contentLength > GATEWAY_MAX_BODY_BYTES) {
      res.statusCode = 413;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'PAYLOAD_TOO_LARGE', message: 'Request exceeds ServiceGateway 15 MiB limit.' }));
      return;
    }
    const resolved = resolveGatewayTarget(req.url ?? '/', method);
    const auth = req.headers.authorization;
    if (!resolved || (resolved.target === 'api' && (typeof auth !== 'string' || !auth.startsWith('Bearer ')))) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'SERVICE_GATEWAY_FORBIDDEN', message: 'Endpoint not permitted from application runtime.' }));
      return;
    }
    const headers = getGatewayHeaders(req.headers, true);
    const targetPort = resolved.target === 'oidc' ? oidcPort : apiPort;
    headers.host = `127.0.0.1:${targetPort}`;
    const failForwarding = (status: number, code: string, message: string): void => {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({ code, message }));
    };
    const proxy = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: resolved.path,
        method,
        headers,
        timeout: GATEWAY_UPSTREAM_TIMEOUT_MS,
      },
      (upRes) => {
        if (res.destroyed || res.writableEnded) {
          upRes.destroy();
          return;
        }
        res.writeHead(upRes.statusCode ?? 502, getGatewayHeaders(upRes.headers));
        pipeline(upRes, res, () => {});
      },
    );
    proxy.on('timeout', () => {
      failForwarding(504, 'GATEWAY_TIMEOUT', 'Upstream service timed out.');
      proxy.destroy();
    });
    proxy.on('error', () => {
      failForwarding(502, 'SERVICE_GATEWAY_UNAVAILABLE', 'Upstream service unavailable.');
    });
    res.once('close', () => {
      if (!res.writableFinished) proxy.destroy();
    });
    let streamedBytes = 0;
    req.on('data', (chunk: Buffer) => {
      streamedBytes += chunk.length;
      if (streamedBytes > GATEWAY_MAX_BODY_BYTES) {
        req.unpipe(proxy);
        failForwarding(413, 'PAYLOAD_TOO_LARGE', 'Request exceeds ServiceGateway 15 MiB limit.');
        proxy.destroy();
      }
    });
    req.on('error', () => proxy.destroy());
    req.pipe(proxy);
  });
  if (production) {
    gw.listen(gatewayPort, '127.0.0.1');
  } else {
    gw.listen(gatewayPort);
  }
}

void bootstrap();

process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
  if (err?.code === 'ECONNRESET' && err?.message === 'aborted') {
    return;
  }
  console.error(err);
  process.exit(1);
});
