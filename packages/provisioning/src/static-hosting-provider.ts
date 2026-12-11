import { cp, mkdir, rm, stat, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  DEFAULT_STATIC_HOSTING_CONFIG,
  validateStaticHostingConfig,
  type StaticHostingStructuredConfig,
} from './hosting-config';
import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisionableResourceType,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

export interface StaticHostingConfig {
  baseDomain: string;
  httpPort: number;
  httpsPort: number;
  dnsPort: number;
  rootDir: string;
}

export function loadStaticHostingConfigFromEnv(): StaticHostingConfig {
  return {
    baseDomain: (process.env.STATIC_HOSTING_BASE_DOMAIN?.trim() || 'devcloud.test').toLowerCase(),
    httpPort: Number(process.env.STATIC_HOSTING_HTTP_PORT ?? '8088'),
    httpsPort: Number(process.env.STATIC_HOSTING_HTTPS_PORT ?? '8443'),
    dnsPort: Number(process.env.STATIC_HOSTING_DNS_PORT ?? '15353'),
    rootDir: process.env.STATIC_HOSTING_ROOT?.trim() || 'd:\\developer-cloud\\.data\\static-hosting',
  };
}

export function getLocalStaticHostname(hostname: string, baseDomain: string): string | null {
  if (!baseDomain.endsWith('.test') || !hostname.endsWith(`.${baseDomain}`)) return null;
  const label = hostname.slice(0, -baseDomain.length - 1);
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? `${label}.localhost` : null;
}

export function getStaticSiteLiveUrls(
  site: { defaultHostname: string; activeDeploymentId: string | null } | null,
  resource: { status: string; isSimulation: boolean },
  config: StaticHostingConfig = loadStaticHostingConfigFromEnv(),
): { httpUrl: string | null; httpsUrl: string | null } {
  if (!site?.activeDeploymentId || resource.status !== 'READY' || resource.isSimulation) {
    return { httpUrl: null, httpsUrl: null };
  }

  const localHostname = getLocalStaticHostname(site.defaultHostname, config.baseDomain);
  return {
    httpUrl: `http://${localHostname ?? site.defaultHostname}:${config.httpPort}/`,
    httpsUrl: localHostname ? null : `https://${site.defaultHostname}:${config.httpsPort}/`,
  };
}

const RESERVED_SUBDOMAINS = new Set([
  'admin',
  'api',
  'auth',
  'dashboard',
  'storage',
  'database',
  'www',
  'mail',
  'dns',
  'ns1',
  'caddy',
  'keycloak',
  'postgres',
  'valkey',
]);

export function validateSubdomainLabel(raw: string): string {
  const label = raw.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])?$/.test(label)) {
    throw new ProvisioningError(
      'INVALID_SUBDOMAIN',
      'Subdomain must be 3-48 lowercase alphanumeric or hyphen characters',
      false,
    );
  }
  if (RESERVED_SUBDOMAINS.has(label)) {
    throw new ProvisioningError(
      'RESERVED_SUBDOMAIN',
      `Subdomain "${label}" is reserved and cannot be claimed`,
      false,
    );
  }
  return label;
}

export function validateCustomDomainHostname(raw: string, baseDomain: string): string {
  const host = raw.trim().toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host.length > 253 ||
    !/^[a-z0-9.-]+$/.test(host) ||
    !host.includes('.') ||
    host.startsWith('.') ||
    host.includes('..')
  ) {
    throw new ProvisioningError('INVALID_CUSTOM_DOMAIN', `Invalid domain hostname: ${raw}`, false);
  }
  if (host === baseDomain || host.endsWith(`.${baseDomain}`) || host.endsWith('.localhost')) {
    throw new ProvisioningError(
      'INVALID_CUSTOM_DOMAIN',
      `Custom domain cannot be under platform base domain ${baseDomain}`,
      false,
    );
  }
  return host;
}

export function deriveSitePaths(rootDir: string, resourceId: string) {
  const safeId = resourceId.replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    sitePublishedRoot: join(rootDir, 'published', safeId),
    deploymentsDir: join(rootDir, 'published', safeId, 'deployments'),
    stagingRoot: join(rootDir, 'staging', safeId),
    caddySiteFile: join(rootDir, 'caddy-config', 'sites', `${safeId}.caddy`),
    reloadSeqFile: join(rootDir, 'caddy-config', 'reload.seq'),
    dnsZoneFile: join(rootDir, 'dns', 'db.devcloud.test'),
  };
}

function renderCaddyServerBody(opts: {
  safeId: string;
  deploymentId: string | null;
  spaMode: boolean;
  config: StaticHostingStructuredConfig;
  isPreview?: boolean;
}): string {
  if (!opts.deploymentId) {
    return `  respond "Site provisioned — deploy a static ZIP archive to publish" 404`;
  }
  const safeDepId = opts.deploymentId.replace(/[^a-zA-Z0-9_-]/g, '');
  const indexDoc = opts.config.indexDocument || 'index.html';

  const headerLines = [
    `    X-Content-Type-Options "nosniff"`,
    `    X-Frame-Options "SAMEORIGIN"`,
  ];
  if (opts.config.responseHeadersPreset === 'STRICT_SECURITY') {
    headerLines.push(
      `    Referrer-Policy "strict-origin-when-cross-origin"`,
      `    Permissions-Policy "geolocation=(), microphone=(), camera=()"`,
    );
  } else if (opts.config.responseHeadersPreset === 'CORS_PUBLIC') {
    headerLines.push(`    Access-Control-Allow-Origin "*"`);
  }
  if (opts.config.cacheControlPreset === 'NO_CACHE') {
    headerLines.push(`    Cache-Control "no-store, max-age=0"`);
  } else if (opts.config.cacheControlPreset === 'IMMUTABLE_ASSETS') {
    headerLines.push(`    Cache-Control "public, max-age=3600"`);
  }
  if (opts.isPreview) {
    headerLines.push(`    X-Robots-Tag "noindex, nofollow"`, `    X-Preview-Deployment "${safeDepId}"`);
  }

  const redirectLines = opts.config.redirects.map(
    (r) => `  redir ${r.from} ${r.to} ${r.status}`,
  );

  const spaTry = opts.spaMode ? `  try_files {path} {path}/ /${indexDoc}` : '';
  return [
    `  root * /srv/sites/${opts.safeId}/deployments/${safeDepId}`,
    `  encode gzip zstd`,
    `  header {`,
    ...headerLines,
    `  }`,
    ...redirectLines,
    `  route {`,
    `    import /etc/caddy/sites/overrides/${opts.safeId}*.caddy`,
    ...(spaTry ? [`  ${spaTry}`] : []),
    `    file_server {`,
    `      index ${indexDoc}`,
    `    }`,
    `  }`,
    `  handle_errors {`,
    `    @404 expression {http.error.status_code} == 404`,
    `    handle @404 {`,
    `      try_files /404.html`,
    `      file_server`,
    `    }`,
    `  }`,
  ].join('\n');
}

export function renderCaddySiteConfig(opts: {
  resourceId: string;
  hostnames: string[];
  activeDeploymentId: string | null;
  spaMode: boolean;
  httpPort: number;
  baseDomain?: string;
  httpsPort: number;
  previewBindings?: Array<{ hostname: string; deploymentId: string }>;
  config?: Partial<StaticHostingStructuredConfig>;
}): string {
  const safeId = opts.resourceId.replace(/[^a-zA-Z0-9_-]/g, '');
  const config = opts.config
    ? validateStaticHostingConfig(opts.config)
    : DEFAULT_STATIC_HOSTING_CONFIG;

  const httpAddresses = (hosts: string[]) => Array.from(new Set(hosts.flatMap((host) => {
    const local = opts.baseDomain && getLocalStaticHostname(host, opts.baseDomain);
    return local ? [host, local] : [host];
  }))).map((host) => `http://${host}:${opts.httpPort}`).join(', ');
  const blocks: string[] = [];
  if (opts.hostnames.length > 0) {
    const httpHosts = httpAddresses(opts.hostnames);
    const httpsHosts = opts.hostnames.map((h) => `https://${h}:${opts.httpsPort}`).join(', ');
    const prodBody = renderCaddyServerBody({
      safeId,
      deploymentId: opts.activeDeploymentId,
      spaMode: opts.spaMode,
      config,
    });
    blocks.push(`${httpHosts} {\n${prodBody}\n}\n\n${httpsHosts} {\n  tls internal\n${prodBody}\n}`);
  }

  for (const preview of opts.previewBindings ?? []) {
    const previewBody = renderCaddyServerBody({
      safeId,
      deploymentId: preview.deploymentId,
      spaMode: opts.spaMode,
      config,
      isPreview: true,
    });
    blocks.push(
      `${httpAddresses([preview.hostname])} {\n${previewBody}\n}\n\nhttps://${preview.hostname}:${opts.httpsPort} {\n  tls internal\n${previewBody}\n}`,
    );
  }

  return blocks.join('\n\n') + '\n';
}

export async function triggerCaddyReload(reloadSeqFile: string): Promise<void> {
  await mkdir(join(reloadSeqFile, '..'), { recursive: true });
  await writeFile(reloadSeqFile, String(Date.now()), 'utf8');
}

export async function syncCoreDnsZoneFile(
  dnsZoneFile: string,
  baseDomain: string,
  subdomains: string[],
): Promise<void> {
  await mkdir(join(dnsZoneFile, '..'), { recursive: true });
  const serial = Math.floor(Date.now() / 1000);
  const lines = [
    `$ORIGIN ${baseDomain}.`,
    `$TTL 60`,
    `@       IN SOA  ns1.${baseDomain}. hostmaster.${baseDomain}. (`,
    `                ${serial} ; serial`,
    `                3600       ; refresh`,
    `                600        ; retry`,
    `                86400      ; expire`,
    `                60 )       ; minimum`,
    `@       IN NS   ns1.${baseDomain}.`,
    `ns1     IN A    127.0.0.1`,
    `@       IN A    127.0.0.1`,
    `*       IN A    127.0.0.1`,
    ...subdomains.map((lbl) => `${lbl.padEnd(16)} IN A    127.0.0.1`),
  ];
  await writeFile(dnsZoneFile, lines.join('\n') + '\n', 'utf8');
}

export class StaticHostingProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'STATIC_HOSTING';
  readonly displayName = 'Static Hosting (Caddy + CoreDNS)';
  readonly isSimulation = false;
  readonly supportedTypes: readonly ProvisionableResourceType[] = ['STATIC_SITE'];

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (input.type !== 'STATIC_SITE') {
      throw new ProvisioningError(
        'UNSUPPORTED_RESOURCE_TYPE',
        `StaticHostingProviderAdapter does not support ${input.type}`,
        false,
      );
    }

    const cfg = loadStaticHostingConfigFromEnv();
    const subdomainLabel = validateSubdomainLabel(input.slug);
    const defaultHostname = `${subdomainLabel}.${cfg.baseDomain}`;
    const paths = deriveSitePaths(cfg.rootDir, input.resourceId);

    await mkdir(paths.deploymentsDir, { recursive: true });
    await mkdir(join(cfg.rootDir, 'caddy-config', 'sites'), { recursive: true });

    const caddyConfig = renderCaddySiteConfig({
      resourceId: input.resourceId,
      hostnames: [defaultHostname],
      activeDeploymentId: null,
      spaMode: true,
      httpPort: cfg.httpPort,
      baseDomain: cfg.baseDomain,
      httpsPort: cfg.httpsPort,
    });
    await writeFile(paths.caddySiteFile, caddyConfig, 'utf8');
    await triggerCaddyReload(paths.reloadSeqFile);

    const exists = await stat(paths.caddySiteFile).then(() => true).catch(() => false);
    if (!exists) {
      throw new ProvisioningError('CADDY_CONFIG_WRITE_FAILED', 'Failed to verify Caddy site route', true);
    }

    return {
      provider: this.providerKey,
      isSimulation: false,
      providerRef: defaultHostname,
      metadata: {
        providerMode: 'STATIC_HOSTING',
        subdomainLabel,
        defaultHostname,
        httpPort: cfg.httpPort,
        httpsPort: cfg.httpsPort,
        dnsPort: cfg.dnsPort,
        spaMode: true,
        provisionedAt: new Date().toISOString(),
      },
    };
  }

  async publishDeployment(opts: {
    resourceId: string;
    deploymentId: string;
    stagedDir: string;
    hostnames: string[];
    spaMode: boolean;
    previewBindings?: Array<{ hostname: string; deploymentId: string }>;
    config?: Partial<StaticHostingStructuredConfig>;
  }): Promise<string> {
    const cfg = loadStaticHostingConfigFromEnv();
    const paths = deriveSitePaths(cfg.rootDir, opts.resourceId);
    const safeDepId = opts.deploymentId.replace(/[^a-zA-Z0-9_-]/g, '');
    const targetDir = join(paths.deploymentsDir, safeDepId);

    await mkdir(paths.deploymentsDir, { recursive: true });
    await cp(opts.stagedDir, targetDir, { recursive: true });

    const caddyConfig = renderCaddySiteConfig({
      resourceId: opts.resourceId,
      hostnames: opts.hostnames,
      activeDeploymentId: safeDepId,
      spaMode: opts.spaMode,
      httpPort: cfg.httpPort,
      baseDomain: cfg.baseDomain,
      httpsPort: cfg.httpsPort,
      previewBindings: opts.previewBindings,
      config: opts.config,
    });
    await writeFile(paths.caddySiteFile, caddyConfig, 'utf8');
    await triggerCaddyReload(paths.reloadSeqFile);
    return targetDir;
  }

  async switchActiveDeployment(opts: {
    resourceId: string;
    deploymentId: string | null;
    hostnames: string[];
    spaMode: boolean;
    previewBindings?: Array<{ hostname: string; deploymentId: string }>;
    config?: Partial<StaticHostingStructuredConfig>;
  }): Promise<void> {
    const cfg = loadStaticHostingConfigFromEnv();
    const paths = deriveSitePaths(cfg.rootDir, opts.resourceId);
    const caddyConfig = renderCaddySiteConfig({
      resourceId: opts.resourceId,
      hostnames: opts.hostnames,
      activeDeploymentId: opts.deploymentId,
      spaMode: opts.spaMode,
      httpPort: cfg.httpPort,
      baseDomain: cfg.baseDomain,
      httpsPort: cfg.httpsPort,
      previewBindings: opts.previewBindings,
      config: opts.config,
    });
    await writeFile(paths.caddySiteFile, caddyConfig, 'utf8');
    await triggerCaddyReload(paths.reloadSeqFile);
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    const cfg = loadStaticHostingConfigFromEnv();
    const paths = deriveSitePaths(cfg.rootDir, input.resourceId);

    // 1. Remove Caddy route first before deleting files
    await rm(paths.caddySiteFile, { force: true });
    await triggerCaddyReload(paths.reloadSeqFile);

    // 2. Delete published & staging directories strictly scoped to resourceId
    await rm(paths.sitePublishedRoot, { recursive: true, force: true });
    await rm(paths.stagingRoot, { recursive: true, force: true });

    const routeExists = await stat(paths.caddySiteFile).then(() => true).catch(() => false);
    const dirExists = await stat(paths.sitePublishedRoot).then(() => true).catch(() => false);
    if (routeExists || dirExists) {
      throw new ProvisioningError('STATIC_SITE_CLEANUP_INCOMPLETE', 'Site files still present', true);
    }

    return {
      confirmedDeleted: true,
      metadata: {
        providerMode: 'STATIC_HOSTING',
        deprovisionedRef: input.providerRef,
        confirmedAt: new Date().toISOString(),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    const cfg = loadStaticHostingConfigFromEnv();
    const paths = deriveSitePaths(cfg.rootDir, input.resourceId);
    const exists = await stat(paths.caddySiteFile).then(() => true).catch(() => false);
    return {
      observedState: exists ? 'READY' : 'ABSENT',
      metadata: {
        providerMode: 'STATIC_HOSTING',
        reconciledAt: new Date().toISOString(),
      },
    };
  }
}
