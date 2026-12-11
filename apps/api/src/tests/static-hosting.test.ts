import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import {
  ProvisioningError,
  extractAndValidateStaticZip,
  getStaticSiteLiveUrls,
  normalizeAndValidateZipEntryPath,
  renderCaddySiteConfig,
  validateCustomDomainHostname,
  validateSubdomainLabel,
} from '@cloud/provisioning';
import { StaticHostingService } from '../static-hosting/static-hosting.service';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

interface ZipEntrySpec {
  name: string;
  content: Buffer;
  unixMode?: number;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: ZipEntrySpec[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.content;
    const crc = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8
    localHeader.writeUInt16LE(0, 8); // store (no compression)
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Unix made by
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    const mode = entry.unixMode ?? 0o100644;
    centralHeader.writeUInt32LE((mode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function makeDbSvc(prismaStub: Record<string, unknown>): DatabaseService {
  const client: DatabaseClient = {
    isClosed: false,
    isIdentityVerified: true,
    getPoolMetrics: () => ({ totalCount: 1, idleCount: 1, waitingCount: 0 }),
    verifyRuntimeIdentity: async () => ({
      database: 'developer_cloud',
      sessionUser: 'cloud_app',
      currentUser: 'cloud_app',
      schema: 'cloud',
    }),
    getVerifiedClient: async () => prismaStub as unknown as VerifiedPrismaClient,
    close: async () => {},
  };
  return DatabaseService.createForTesting(client);
}

function makeService(opts: { role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER' }) {
  const siteRecord = {
    id: 'site-1',
    resourceId: 'res-1',
    workspaceId: 'ws-1',
    projectId: 'proj-1',
    environmentId: 'env-1',
    subdomainLabel: 'portfolio',
    defaultHostname: 'portfolio.devcloud.test',
    spaMode: true,
    activeDeploymentId: null,
    retainedBytes: 0n,
    maxRetainedDeployments: 3,
    domains: [
      {
        id: 'dom-1',
        hostname: 'portfolio.devcloud.test',
        isPrimary: true,
        isCustom: false,
        status: 'ACTIVE',
        verificationTxtName: null,
        verificationTxtValue: null,
        verifiedAt: new Date(),
      },
    ],
    deployments: [],
    resource: {
      id: 'res-1',
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
      name: 'Portfolio Site',
      slug: 'portfolio',
      provider: 'CADDY_COREDNS',
      isSimulation: false,
      status: 'READY',
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      environment: {
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        project: { id: 'proj-1', name: 'Core Platform', slug: 'core-platform' },
      },
      operations: [],
    },
  };

  const prismaStub = {
    staticSite: {
      findMany: async () => [siteRecord],
      findFirst: async () => siteRecord,
      findUnique: async () => null,
      update: async () => siteRecord,
    },
    siteDomain: {
      findFirst: async () => null,
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'dom-custom-1',
        ...data,
        verifiedAt: null,
      }),
    },
    resource: {
      findFirst: async () => siteRecord.resource,
    },
  };

  const dbSvc = makeDbSvc(prismaStub);
  const requireRole = async (_userId: string, _wsId: string, allowed: string[]) => {
    if (!allowed.includes(opts.role)) {
      throw new ForbiddenException(`Role ${opts.role} lacks permission`);
    }
    return { role: opts.role };
  };

  const authz = {
    requireRole,
    requireMembership: requireRole,
  } as unknown as WorkspaceAuthzService;

  const audit = {
    record: async () => {},
  } as unknown as AuditService;

  const resourcesService = {
    createResource: async (userId: string, wsId: string) => {
      await requireRole(userId, wsId, ['OWNER', 'ADMIN', 'DEVELOPER']);
      return { resource: { id: 'res-new', status: 'PROVISIONING' }, operation: { id: 'op-1' } };
    },
    deleteResource: async (userId: string, wsId: string) => {
      await requireRole(userId, wsId, ['OWNER', 'ADMIN']);
      return { status: 'DELETING', operationId: 'op-del-1' };
    },
  } as unknown as ResourcesService;

  return new StaticHostingService(dbSvc, authz, audit, resourcesService);
}

test('subdomain validation enforces DNS rules and reserved labels', () => {
  assert.equal(validateSubdomainLabel('Portfolio-V2'), 'portfolio-v2');
  assert.throws(() => validateSubdomainLabel('api'), ProvisioningError);
  assert.throws(() => validateSubdomainLabel('www'), ProvisioningError);
  assert.throws(() => validateSubdomainLabel('admin'), ProvisioningError);
  assert.throws(() => validateSubdomainLabel('-bad'), ProvisioningError);
  assert.throws(() => validateSubdomainLabel('bad_underscore'), ProvisioningError);
});

test('custom domain validation rejects base domain and invalid hostnames', () => {
  assert.equal(validateCustomDomainHostname('docs.example.test', 'devcloud.test'), 'docs.example.test');
  assert.throws(() => validateCustomDomainHostname('app.devcloud.test', 'devcloud.test'), ProvisioningError);
  assert.throws(() => validateCustomDomainHostname('localhost', 'devcloud.test'), ProvisioningError);
  assert.throws(() => validateCustomDomainHostname('not_valid..host', 'devcloud.test'), ProvisioningError);
});

test('zip entry path normalization blocks traversal, absolute paths, and nested archives', () => {
  assert.deepEqual(normalizeAndValidateZipEntryPath('assets/app.js'), {
    normalized: 'assets/app.js',
    isDirectory: false,
  });
  assert.throws(() => normalizeAndValidateZipEntryPath('../etc/passwd'), ProvisioningError);
  assert.throws(() => normalizeAndValidateZipEntryPath('/etc/passwd'), ProvisioningError);
  assert.throws(() => normalizeAndValidateZipEntryPath('C:\\windows\\win.ini'), ProvisioningError);
  assert.throws(() => normalizeAndValidateZipEntryPath('bundle.zip'), ProvisioningError);
});

test('extractAndValidateStaticZip accepts valid bundle and rejects symlinks, collisions, and missing index.html', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'dc-zip-test-'));
  try {
    // 1. Valid bundle
    const validZip = join(workDir, 'valid.zip');
    const validOut = join(workDir, 'out-valid');
    await writeFile(
      validZip,
      buildStoredZip([
        { name: 'index.html', content: Buffer.from('<h1>Hello v1</h1>') },
        { name: 'styles/main.css', content: Buffer.from('body { color: #111; }') },
        { name: 'app.js', content: Buffer.from('console.log("ok");') },
      ]),
    );
    const result = await extractAndValidateStaticZip(validZip, validOut);
    assert.equal(result.fileCount, 3);
    assert.ok(result.extractedBytes > 0);
    assert.equal(result.hasIndexHtml, true);
    const extractedHtml = await readFile(join(validOut, 'index.html'), 'utf8');
    assert.equal(extractedHtml, '<h1>Hello v1</h1>');

    // 2. Symlink rejection
    const symlinkZip = join(workDir, 'symlink.zip');
    await writeFile(
      symlinkZip,
      buildStoredZip([
        { name: 'index.html', content: Buffer.from('<h1>Hi</h1>') },
        { name: 'link.txt', content: Buffer.from('/etc/passwd'), unixMode: 0o120777 },
      ]),
    );
    await assert.rejects(
      () => extractAndValidateStaticZip(symlinkZip, join(workDir, 'out-sym')),
      (err: unknown) => err instanceof ProvisioningError && /symlink/i.test(err.message),
    );

    // 3. Case-insensitive collision rejection
    const collisionZip = join(workDir, 'collision.zip');
    await writeFile(
      collisionZip,
      buildStoredZip([
        { name: 'index.html', content: Buffer.from('<h1>Hi</h1>') },
        { name: 'App.js', content: Buffer.from('1') },
        { name: 'app.js', content: Buffer.from('2') },
      ]),
    );
    await assert.rejects(
      () => extractAndValidateStaticZip(collisionZip, join(workDir, 'out-col')),
      (err: unknown) => err instanceof ProvisioningError && /colliding/i.test(err.message),
    );

    // 4. Missing index.html rejection
    const noIndexZip = join(workDir, 'noindex.zip');
    await writeFile(
      noIndexZip,
      buildStoredZip([{ name: 'about.html', content: Buffer.from('<h1>About</h1>') }]),
    );
    await assert.rejects(
      () => extractAndValidateStaticZip(noIndexZip, join(workDir, 'out-noindex')),
      (err: unknown) => err instanceof ProvisioningError && /index\.html/i.test(err.message),
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test('renderCaddySiteConfig generates strict headers and SPA fallback', () => {
  const cfg = renderCaddySiteConfig({
    resourceId: 'res-1',
    hostnames: ['portfolio.devcloud.test'],
    activeDeploymentId: 'dep-1',
    spaMode: true,
    httpPort: 8088,
    httpsPort: 8443,
  });
  assert.ok(cfg.includes('http://portfolio.devcloud.test:8088'));
  assert.ok(cfg.includes('https://portfolio.devcloud.test:8443'));
  assert.ok(cfg.includes('tls internal'));
  assert.ok(cfg.includes('try_files {path} {path}/ /index.html'));
  assert.ok(cfg.includes('X-Content-Type-Options "nosniff"'));
});

test('StaticHostingService enforces RBAC and delete confirmName', async () => {
  const viewerSvc = makeService({ role: 'VIEWER' });
  await assert.rejects(
    () =>
      viewerSvc.createSite('u-1', 'ws-1', {
        projectId: 'proj-1',
        environmentId: 'env-1',
        name: 'Viewer Site',
      }),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.updateSiteSettings('u-1', 'ws-1', 'site-1', { spaMode: false }),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.deleteSite('u-1', 'ws-1', 'site-1', 'Portfolio Site'),
    ForbiddenException,
  );

  const devSvc = makeService({ role: 'DEVELOPER' });
  await assert.rejects(
    () => devSvc.deleteSite('u-1', 'ws-1', 'site-1', 'Portfolio Site'),
    ForbiddenException,
  );

  const ownerSvc = makeService({ role: 'OWNER' });
  await assert.rejects(
    () => ownerSvc.deleteSite('u-1', 'ws-1', 'site-1', 'Wrong Name'),
    BadRequestException,
  );
  const delRes = await ownerSvc.deleteSite('u-1', 'ws-1', 'site-1', 'Portfolio Site');
  assert.ok(delRes);
});


test('Only active static deployments get live URLs and local routes use a localhost alias', () => {
  const config = { baseDomain: 'devcloud.test', httpPort: 8088, httpsPort: 8443, dnsPort: 15353, rootDir: '' };
  const resource = { status: 'READY', isSimulation: false };
  const unpublished = { defaultHostname: 'portfolio.devcloud.test', activeDeploymentId: null };
  assert.deepEqual(getStaticSiteLiveUrls(unpublished, resource, config), { httpUrl: null, httpsUrl: null });

  const published = { ...unpublished, activeDeploymentId: 'deployment-1' };
  const urls = getStaticSiteLiveUrls(published, resource, config);
  assert.deepEqual(urls, { httpUrl: 'http://portfolio.localhost:8088/', httpsUrl: null });
  const caddy = renderCaddySiteConfig({
    ...config, resourceId: 'site-1', hostnames: [published.defaultHostname],
    activeDeploymentId: published.activeDeploymentId, spaMode: true,
  });
  assert.match(caddy, /http:\/\/portfolio\.localhost:8088/);
  assert.doesNotMatch(caddy, /https:\/\/portfolio\.localhost/);
  assert.throws(() => validateCustomDomainHostname('portfolio.localhost', config.baseDomain), ProvisioningError);
});
