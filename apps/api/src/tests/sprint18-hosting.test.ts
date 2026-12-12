import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  buildPreviewHostname,
  parseContainerEnvBulkImport,
  renderCaddySiteConfig,
  validateContainerHealthCheckConfig,
  validateStaticHostingConfig,
} from '@cloud/provisioning';
import { ContainerHostingService } from '../container-hosting/container-hosting.service';
import { DeploymentsService } from '../deployments/deployments.service';
import { StaticHostingService } from '../static-hosting/static-hosting.service';

test('HST-18-01: Static hosting config validation blocks unsafe paths/CRLF and Caddy renders isolated previews', () => {
  const valid = validateStaticHostingConfig({
    indexDocument: 'app.html',
    redirects: [{ from: '/docs', to: '/documentation', status: 301 }],
    responseHeadersPreset: 'STRICT_SECURITY',
    cacheControlPreset: 'NO_CACHE',
  });
  assert.equal(valid.indexDocument, 'app.html');
  assert.equal(valid.redirects.length, 1);

  assert.throws(
    () => validateStaticHostingConfig({ indexDocument: '../etc/passwd.html' }),
    /safe relative/i,
  );
  assert.throws(
    () =>
      validateStaticHostingConfig({
        redirects: [{ from: '/api/login', to: '/evil', status: 302 }],
      }),
    /Invalid redirect source/,
  );
  assert.throws(
    () =>
      validateStaticHostingConfig({
        redirects: [{ from: '/ok\r\nheader', to: '/next', status: 302 }],
      }),
    /control characters/i,
  );

  const previewHost = buildPreviewHostname('my-site', 'dep_123456789', 'devcloud.test');
  assert.equal(previewHost, 'p-23456789-my-site.devcloud.test');

  const caddy = renderCaddySiteConfig({
    resourceId: 'res_1',
    hostnames: ['my-site.devcloud.test'],
    activeDeploymentId: 'dep_prod',
    spaMode: true,
    httpPort: 8088,
    httpsPort: 8443,
    previewBindings: [{ hostname: previewHost, deploymentId: 'dep_123456789' }],
    config: valid,
  });
  assert.match(caddy, /deployments\/dep_prod/);
  assert.match(caddy, /p-23456789-my-site\.devcloud\.test:8088/);
  assert.match(caddy, /X-Robots-Tag "noindex, nofollow"/);
});

test('HST-18-02: Container health check and bulk env import enforce strict bounds and reject SSRF/CRLF', () => {
  const hc = validateContainerHealthCheckConfig({
    containerPort: 8080,
    healthCheckPath: '/healthz',
    healthIntervalSeconds: 15,
    healthTimeoutSeconds: 3,
    healthRetries: 4,
    healthStartPeriodSeconds: 10,
  });
  assert.equal(hc.containerPort, 8080);

  assert.throws(
    () =>
      validateContainerHealthCheckConfig({
        containerPort: 8080,
        healthCheckPath: 'http://169.254.169.254/latest',
      }),
    /safe relative HTTP path/,
  );
  assert.throws(
    () =>
      validateContainerHealthCheckConfig({
        containerPort: 8080,
        healthCheckPath: '/ok',
        healthIntervalSeconds: 5,
        healthTimeoutSeconds: 10,
      }),
    /< interval/,
  );

  const envVars = parseContainerEnvBulkImport('# comment\nAPP_PORT=8080\nAPP_ENV="local"\n', true);
  assert.deepEqual(envVars, [
    { key: 'APP_PORT', value: '8080', isSecret: true },
    { key: 'APP_ENV', value: 'local', isSecret: true },
  ]);

  assert.throws(() => parseContainerEnvBulkImport('PORT=8080'), /Platform-managed/);
  assert.throws(() => parseContainerEnvBulkImport('INVALID_LINE_NO_EQUALS'), /KEY=VALUE/);
});

test('HST-18-03: Static preview limit (max 3) and unverified primary domain rejection', async () => {
  const fakePrisma = {
    staticSite: {
      findFirst: async () => ({
        id: 'site_1',
        subdomainLabel: 'demo',
        spaMode: true,
        activeDeploymentId: 'dep_prod',
        deployments: [],
        domains: [],
        resource: { id: 'res_1', status: 'READY', isSimulation: false, workspaceId: 'ws_1', environment: { slug: 'development' } },
      }),
    },
    siteDeployment: {
      findFirst: async () => ({
        id: 'dep_2',
        siteId: 'site_1',
        workspaceId: 'ws_1',
        status: 'READY',
        previewHostname: null,
      }),
      count: async () => 3,
    },
    siteDomain: {
      findFirst: async () => ({
        id: 'dom_1',
        hostname: 'custom.example.com',
        status: 'PENDING_VERIFICATION',
      }),
    },
  };

  const svc = new StaticHostingService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {} as never,
  );

  await assert.rejects(
    () => svc.enablePreviewDeployment('user_1', 'ws_1', 'site_1', 'dep_2'),
    ConflictException,
  );
  await assert.rejects(
    () => svc.setPrimaryDomain('user_1', 'ws_1', 'site_1', 'dom_1'),
    BadRequestException,
  );
});

test('HST-18-04: Stopped container stats report unavailable explicitly and Deployment Center paginates cleanly', async () => {
  const fakePrisma = {
    containerApplication: {
      findFirst: async () => ({
        id: 'capp_1',
        activeContainerName: null,
        cpuMillicoresLimit: 250,
        memoryMbLimit: 256,
        observations: [],
        deployments: [],
        domains: [],
        envVars: [],
        resource: { id: 'res_c1', status: 'READY', isSimulation: false },
      }),
    },
    siteDeployment: {
      findMany: async () => [],
    },
    containerDeployment: {
      findMany: async () => [],
    },
  };

  const chSvc = new ContainerHostingService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {} as never,
  );
  const stats = await chSvc.getRuntimeStats('user_1', 'ws_1', 'capp_1');
  assert.equal(stats.available, false);
  assert.match(String(stats.unavailableReason), /stopped/i);

  const depSvc = new DeploymentsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
  );
  const page = await depSvc.listWorkspaceDeployments('user_1', 'ws_1', { page: 1, limit: 10 });
  assert.equal(page.pagination.page, 1);
  assert.equal(page.items.length, 0);
});
