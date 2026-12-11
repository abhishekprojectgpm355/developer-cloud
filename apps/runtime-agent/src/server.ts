import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { APPROVED_CONTAINER_IMAGES, assertNoForbiddenFields, validateManagedVolumeMounts } from './allowlist.js';
import {
  createManagedContainer,
  createManagedVolume,
  getRuntimeCapabilities,
  inspectApprovedImage,
  inspectManagedContainer,
  inspectManagedVolumeUsage,
  probeManagedContainerHealth,
  probeManagedWorkerHeartbeat,
  publishTraefikRoute,
  pullApprovedImage,
  readManagedContainerLogs,
  readManagedContainerStats,
  readTraefikDynamicConfig,
  reconcileManagedContainers,
  removeManagedContainer,
  removeManagedVolume,
  removeTraefikRoute,
  restartManagedContainer,
  startManagedContainer,
  stopManagedContainer,
} from './docker-cli.js';

const MAX_BODY_BYTES = 128 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON object body required');
  }
  const record = parsed as Record<string, unknown>;
  assertNoForbiddenFields(record);
  return record;
}

function isAuthorized(req: IncomingMessage, expectedToken: string): boolean {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return false;
  const provided = Buffer.from(auth.slice(7).trim(), 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  if (provided.length !== expected.length || expected.length === 0) return false;
  return timingSafeEqual(provided, expected);
}

export function createRuntimeAgentServer(token: string) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'GET' && url.pathname === '/v1/health') {
      sendJson(res, 200, { status: 'ok', service: 'runtime-agent' });
      return;
    }

    if (!isAuthorized(req, token)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    try {
      if (method === 'GET' && url.pathname === '/v1/capabilities') {
        sendJson(res, 200, await getRuntimeCapabilities());
        return;
      }

      if (method === 'GET' && url.pathname === '/v1/images') {
        sendJson(res, 200, { images: APPROVED_CONTAINER_IMAGES });
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/images/validate') {
        const body = await readJsonBody(req);
        const image = String(body.image ?? '');
        const info = await inspectApprovedImage(image);
        sendJson(res, 200, info);
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/images/inspect') {
        const body = await readJsonBody(req);
        const image = String(body.image ?? '');
        const info = await inspectApprovedImage(image);
        sendJson(res, 200, info);
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/images/pull') {
        const body = await readJsonBody(req);
        const image = String(body.image ?? '');
        const pulled = await pullApprovedImage(image);
        sendJson(res, 200, { image: pulled });
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/containers/create') {
        const body = await readJsonBody(req);
        const envVars: Record<string, string> = {};
        if (body.envVars && typeof body.envVars === 'object' && !Array.isArray(body.envVars)) {
          for (const [k, v] of Object.entries(body.envVars as Record<string, unknown>)) {
            if (typeof v !== 'string') {
              throw new Error(`Environment variable ${k} must be a string`);
            }
            envVars[k] = v;
          }
        }
        const managedVolumes = validateManagedVolumeMounts(body.managedVolumes);
        const created = await createManagedContainer({
          workspaceId: String(body.workspaceId ?? ''),
          resourceId: String(body.resourceId ?? ''),
          applicationId: String(body.applicationId ?? ''),
          deploymentId: String(body.deploymentId ?? ''),
          imageKeyOrRef: String(body.imageKeyOrRef ?? ''),
          containerPort: Number(body.containerPort ?? 8080),
          cpuMillicoresLimit: Number(body.cpuMillicoresLimit ?? 250),
          memoryMbLimit: Number(body.memoryMbLimit ?? 256),
          pidsLimit: Number(body.pidsLimit ?? 64),
          tmpfsMbLimit: Number(body.tmpfsMbLimit ?? 32),
          envVars,
          managedVolumes,
          entrypoint: Array.isArray(body.entrypoint) ? body.entrypoint.map(String) : undefined,
          command: Array.isArray(body.command) ? body.command.map(String) : undefined,
        });
        sendJson(res, 201, { container: created });
        return;
      }

      const containerMatch = url.pathname.match(
        /^\/v1\/containers\/([a-z0-9-]+)(?:\/(start|stop|restart|logs|stats|probe|worker-heartbeat))?$/,
      );
      if (containerMatch) {
        const containerName = containerMatch[1]!;
        const action = containerMatch[2];
        const expectedResourceId = url.searchParams.get('resourceId') ?? undefined;

        if (!action && method === 'GET') {
          const inspected = await inspectManagedContainer(containerName, expectedResourceId);
          if (!inspected) {
            sendJson(res, 404, { error: 'Managed container not found' });
            return;
          }
          sendJson(res, 200, { container: inspected });
          return;
        }

        if (!action && method === 'DELETE') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const removed = await removeManagedContainer(containerName, resourceId);
          sendJson(res, 200, { removed });
          return;
        }

        if (action === 'start' && method === 'POST') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const container = await startManagedContainer(containerName, resourceId);
          sendJson(res, 200, { container });
          return;
        }

        if (action === 'stop' && method === 'POST') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const container = await stopManagedContainer(containerName, resourceId);
          sendJson(res, 200, { container });
          return;
        }

        if (action === 'restart' && method === 'POST') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const container = await restartManagedContainer(containerName, resourceId);
          sendJson(res, 200, { container });
          return;
        }

        if (action === 'logs' && method === 'GET') {
          const tail = Number(url.searchParams.get('tail') ?? '100');
          const resourceId = url.searchParams.get('resourceId') ?? '';
          const lines = await readManagedContainerLogs(containerName, resourceId, tail);
          sendJson(res, 200, { lines });
          return;
        }

        if (action === 'stats' && method === 'GET') {
          const resourceId = url.searchParams.get('resourceId') ?? '';
          const stats = await readManagedContainerStats(containerName, resourceId);
          sendJson(res, 200, { stats });
          return;
        }

        if (action === 'probe' && method === 'POST') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const containerPort = Number(body.containerPort ?? 8080);
          const healthCheckPath = String(body.healthCheckPath ?? '/');
          const probe = await probeManagedContainerHealth(
            containerName,
            resourceId,
            containerPort,
            healthCheckPath,
          );
          sendJson(res, 200, probe);
          return;
        }

        if (action === 'worker-heartbeat' && method === 'POST') {
          const body = await readJsonBody(req);
          const resourceId = String(body.resourceId ?? expectedResourceId ?? '');
          const heartbeatPath = typeof body.heartbeatPath === 'string' ? body.heartbeatPath : null;
          const maxAgeSec = Number(body.maxAgeSec ?? 120);
          const hb = await probeManagedWorkerHeartbeat(
            containerName,
            resourceId,
            heartbeatPath,
            maxAgeSec,
          );
          sendJson(res, 200, hb);
          return;
        }
      }

      if (method === 'POST' && url.pathname === '/v1/volumes/create') {
        const body = await readJsonBody(req);
        const volume = await createManagedVolume({
          workspaceId: String(body.workspaceId ?? ''),
          volumeId: String(body.volumeId ?? ''),
          dockerVolumeName: String(body.dockerVolumeName ?? ''),
        });
        sendJson(res, 201, { volume });
        return;
      }

      const volUsageMatch = url.pathname.match(/^\/v1\/volumes\/(dc-vol-[a-z0-9-]+)\/usage$/);
      if (volUsageMatch && method === 'GET') {
        const usage = await inspectManagedVolumeUsage(volUsageMatch[1]!);
        sendJson(res, 200, { usage });
        return;
      }

      const volDeleteMatch = url.pathname.match(/^\/v1\/volumes\/(dc-vol-[a-z0-9-]+)$/);
      if (volDeleteMatch && method === 'DELETE') {
        const removed = await removeManagedVolume(volDeleteMatch[1]!);
        sendJson(res, 200, { removed });
        return;
      }

      if (method === 'GET' && url.pathname === '/v1/traefik/config') {
        const cfg = await readTraefikDynamicConfig();
        sendJson(res, 200, cfg);
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/routes/publish') {
        const body = await readJsonBody(req);
        const extraHostnames = Array.isArray(body.extraHostnames)
          ? body.extraHostnames.map((h) => String(h))
          : undefined;
        await publishTraefikRoute({
          resourceId: String(body.resourceId ?? ''),
          hostname: String(body.hostname ?? ''),
          extraHostnames,
          containerName: String(body.containerName ?? ''),
          containerPort: Number(body.containerPort ?? 8080),
          healthCheckPath: String(body.healthCheckPath ?? '/'),
        });
        sendJson(res, 200, { published: true });
        return;
      }

      const routeMatch = url.pathname.match(/^\/v1\/routes\/([a-zA-Z0-9_-]+)$/);
      if (routeMatch && method === 'DELETE') {
        await removeTraefikRoute(routeMatch[1]!);
        sendJson(res, 200, { removed: true });
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/reconcile') {
        const result = await reconcileManagedContainers();
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Runtime agent error';
      sendJson(res, 400, { error: message });
    }
  });
}
