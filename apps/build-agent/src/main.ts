import {
  OWNER_DOCKERFILE_PACKAGE_KEY,
  extractAndValidateStaticZip,
  getTrustedBuildFixture,
  validateTrustedDockerfileContent,
} from '@cloud/provisioning';
import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import * as path from 'node:path';

const PORT = Number(process.env.BUILD_AGENT_PORT ?? 4020);
const HOST = process.env.BUILD_AGENT_HOST?.trim() || '127.0.0.1';
const LOCAL_TOKEN = 'devcloud-build-agent-local-token';
const TOKEN = process.env.BUILD_AGENT_TOKEN?.trim() || LOCAL_TOKEN;
if ((!['127.0.0.1', '::1'].includes(HOST) || process.env.NODE_ENV === 'production') &&
    (TOKEN === LOCAL_TOKEN || TOKEN.length < 32)) {
  throw new Error('Configure a strong BUILD_AGENT_TOKEN for production or non-loopback binding.');
}
const REGISTRY_HOST = (process.env.PRIVATE_REGISTRY_HOST?.trim() || '127.0.0.1:5000').replace(/^https?:\/\//, '');
const MAX_ZIP_BYTES = 10 * 1024 * 1024;
const MAX_LOG_BYTES = 128 * 1024;

let activeBuildId: string | null = null;
let activeCancel: (() => void) | null = null;

function isAuthorized(req: http.IncomingMessage): boolean {
  const hdr = req.headers.authorization;
  if (typeof hdr !== 'string' || !hdr.startsWith('Bearer ')) return false;
  const provided = Buffer.from(hdr.slice(7).trim(), 'utf8');
  const expected = Buffer.from(TOKEN, 'utf8');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function runDocker(args: string[], timeoutMs: number, onCancel: (fn: () => void) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let canceled = false;
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Build timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    onCancel(() => {
      canceled = true;
      proc.kill('SIGKILL');
    });
    proc.stdout.on('data', (d) => {
      out += String(d);
      if (out.length > MAX_LOG_BYTES) out = out.slice(-MAX_LOG_BYTES);
    });
    proc.stderr.on('data', (d) => {
      out += String(d);
      if (out.length > MAX_LOG_BYTES) out = out.slice(-MAX_LOG_BYTES);
    });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (canceled) reject(new Error('Build canceled'));
      else if (code !== 0) reject(new Error(`Docker exited ${code}: ${out.slice(-1000)}`));
      else resolve(out);
    });
  });
}

export function createBuildAgentServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
    if ((url.pathname === '/health' || url.pathname === '/v1/health') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, activeBuildId }));
      return;
    }

    if (!isAuthorized(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized build-agent request' }));
      return;
    }

    if (url.pathname === '/builds/execute' && req.method === 'POST') {
      if (activeBuildId) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Concurrent build limit reached (max 1)' }));
        return;
      }
      const buildId = url.searchParams.get('buildId')?.replace(/[^a-zA-Z0-9_-]/g, '') ?? '';
      const repositoryPath = url.searchParams.get('repositoryPath') ?? '';
      const imageTag = (url.searchParams.get('imageTag') ?? 'v1').replace(/[^a-zA-Z0-9._-]/g, '-');
      const sourceType = url.searchParams.get('sourceType') ?? 'TRUSTED_FIXTURE';
      const fixtureKey = url.searchParams.get('fixtureKey') ?? '';
      const ownerAuthorized = url.searchParams.get('ownerAuthorized') === 'true';
      const rawDockerfilePath = (url.searchParams.get('dockerfilePath') ?? 'Dockerfile').trim() || 'Dockerfile';
      const fixture = getTrustedBuildFixture(fixtureKey);

      const isOwnerDockerfile =
        sourceType === 'OWNER_DOCKERFILE_PACKAGE' &&
        fixtureKey === OWNER_DOCKERFILE_PACKAGE_KEY &&
        ownerAuthorized;

      if (!buildId || !/^ws-[a-z0-9]+\/[a-z0-9-]+$/.test(repositoryPath) || (!fixture && !isOwnerDockerfile)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'Invalid buildId, repositoryPath, or unauthorized/unapproved build source',
          }),
        );
        return;
      }

      if (
        rawDockerfilePath.includes('..') ||
        rawDockerfilePath.startsWith('/') ||
        rawDockerfilePath.includes('\\')
      ) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid dockerfilePath' }));
        return;
      }

      activeBuildId = buildId;
      const buildDir = path.resolve(process.env.DEVCLOUD_DATA_ROOT || process.cwd(), '.tmp-build-agent', buildId);
      const extractDir = path.join(buildDir, 'context');
      try {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buffer.length;
          if (total > MAX_ZIP_BYTES) {
            res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
            res.end(JSON.stringify({ error: 'Archive exceeds 10 MiB limit' }));
            return;
          }
          chunks.push(buffer);
        }
        await mkdir(extractDir, { recursive: true });
        const archivePath = path.join(buildDir, 'source.zip');
        await writeFile(archivePath, Buffer.concat(chunks));
        const validated = await extractAndValidateStaticZip(archivePath, extractDir, {
          requireIndexHtml: !isOwnerDockerfile,
        });
        let dockerfileFullPath = path.join(extractDir, 'Dockerfile');
        let dockerfileMeta: Record<string, unknown> | undefined;

        if (isOwnerDockerfile) {
          dockerfileFullPath = path.resolve(extractDir, rawDockerfilePath);
          if (!dockerfileFullPath.startsWith(path.resolve(extractDir) + path.sep)) {
            throw new Error('Dockerfile path escaped build context');
          }
          const dfContent = await readFile(dockerfileFullPath, 'utf8').catch(() => {
            throw new Error(`Dockerfile not found at "${rawDockerfilePath}" inside source package`);
          });
          dockerfileMeta = validateTrustedDockerfileContent(rawDockerfilePath, dfContent) as unknown as Record<string, unknown>;
        } else {
          await writeFile(dockerfileFullPath, fixture!.dockerfileTemplate, 'utf8');
        }

        const fullRef = `${REGISTRY_HOST}/${repositoryPath}:${imageTag}`;
        const buildLogs = await runDocker(
          ['build', '--network=none', '--memory=256m', '-f', dockerfileFullPath, '-t', fullRef, extractDir],
          120_000,
          (fn) => { activeCancel = fn; },
        );
        const pushLogs = await runDocker(['push', fullRef], 60_000, (fn) => { activeCancel = fn; });

        const manifestRes = await fetch(`http://${REGISTRY_HOST}/v2/${repositoryPath}/manifests/${imageTag}`, {
          headers: {
            Accept:
              'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json',
          },
        });
        if (!manifestRes.ok) {
          throw new Error(`Registry manifest verification failed (${manifestRes.status})`);
        }
        const digest = manifestRes.headers.get('docker-content-digest');
        if (!digest || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
          throw new Error('Registry did not return a valid SHA-256 digest');
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            buildId,
            digest,
            extractedBytes: validated.extractedBytes,
            dockerfileMeta,
            logs: `${buildLogs}\n${pushLogs}`.slice(-8000),
          }),
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Build agent error' }));
      } finally {
        activeCancel = null;
        await rm(buildDir, { recursive: true, force: true }).catch(() => undefined);
        activeBuildId = null;
      }
      return;
    }

    if (url.pathname.startsWith('/builds/') && url.pathname.endsWith('/cancel') && req.method === 'POST') {
      const targetId = url.pathname.split('/')[2];
      if (targetId && targetId === activeBuildId && activeCancel) {
        activeCancel();
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ canceled: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}

if (require.main === module) {
  const server = createBuildAgentServer();
  server.listen(PORT, HOST, () => {
    console.log(`[build-agent] listening on http://${HOST}:${PORT}`);
  });
}
