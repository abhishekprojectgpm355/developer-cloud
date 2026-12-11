export interface PublicPlatformEndpoints {
  environment: 'local' | 'test' | 'staging' | 'production';
  websiteOrigin: string;
  consoleOrigin: string;
  apiOrigin: string;
  docsOrigin: string;
  authIssuerBase: string | null;
  storagePublicOrigin: string | null;
  registryOrigin: string | null;
  appHostingDomainSuffix: string;
  staticHostingDomainSuffix: string;
  statusOrigin: string;
}

export interface PrivateServiceEndpoints {
  postgresHost: string;
  valkeyHost: string;
  s3InternalEndpoint: string;
  keycloakInternalUrl: string;
  registryInternalUrl: string;
  buildAgentUrl: string;
  runtimeAgentUrl: string;
}

export function getPublicPlatformEndpoints(
  env: NodeJS.ProcessEnv = process.env,
): PublicPlatformEndpoints {
  const mode = (env.PLATFORM_RELEASE_MODE?.trim() || 'local').toLowerCase();
  const environment =
    mode === 'production' || env.NODE_ENV === 'production'
      ? env.PRODUCTION_TIER === 'staging'
        ? 'staging'
        : 'production'
      : env.NODE_ENV === 'test'
        ? 'test'
        : 'local';

  const deployed = environment === 'production' || environment === 'staging';
  const readUrl = deployed ? getOptionalPublicUrl : getSafeDiscoveryUrl;
  const webOrigin = readUrl(env.WEB_BASE_URL) ?? readUrl(env.BETTER_AUTH_URL)
    ?? (deployed ? '' : 'http://127.0.0.1:3000');
  const apiOrigin = readUrl(env.API_PUBLIC_URL) ?? (deployed ? '' : 'http://127.0.0.1:4000/api/v1');

  return {
    environment,
    websiteOrigin: readUrl(env.WEBSITE_PUBLIC_URL) ?? webOrigin,
    consoleOrigin: webOrigin,
    apiOrigin,
    docsOrigin: `${webOrigin}/docs`,
    authIssuerBase: readUrl(env.KEYCLOAK_PUBLIC_URL) ?? (deployed ? null : 'http://127.0.0.1:8080'),
    storagePublicOrigin: readUrl(env.S3_PUBLIC_ENDPOINT) ?? (deployed ? null : 'http://127.0.0.1:8333'),
    registryOrigin: readUrl(env.REGISTRY_PUBLIC_URL) ?? (deployed ? null : 'http://127.0.0.1:5000'),
    appHostingDomainSuffix: deployed ? env.CONTAINER_APPS_DOMAIN?.trim() ?? '' : env.APP_DOMAIN_SUFFIX?.trim() || 'apps.devcloud.test',
    staticHostingDomainSuffix: deployed ? env.STATIC_APPS_DOMAIN?.trim() ?? '' : env.STATIC_DOMAIN_SUFFIX?.trim() || 'devcloud.test',
    statusOrigin: `${webOrigin}/status`,
  };
}

function getSafeDiscoveryUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
    ? url.href.replace(/\/$/, '') : null;
}

function getOptionalPublicUrl(raw: string | undefined): string | null {
  const value = getSafeDiscoveryUrl(raw);
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname) ||
      /(?:^|\.)(?:local|localhost|test|invalid|internal|example\.(?:com|org|net))$/i.test(url.hostname)) {
    return null;
  }
  return value;
}

export function getPrivateServiceEndpoints(
  env: NodeJS.ProcessEnv = process.env,
): PrivateServiceEndpoints {
  return {
    postgresHost: env.POSTGRES_HOST?.trim() || '127.0.0.1',
    valkeyHost: env.VALKEY_HOST?.trim() || '127.0.0.1',
    s3InternalEndpoint: env.S3_ENDPOINT?.trim() || 'http://127.0.0.1:8333',
    keycloakInternalUrl: env.KEYCLOAK_URL?.trim() || 'http://127.0.0.1:8080',
    registryInternalUrl: env.REGISTRY_URL?.trim() || 'http://127.0.0.1:5000',
    buildAgentUrl: env.BUILD_AGENT_URL?.trim() || 'http://127.0.0.1:4101',
    runtimeAgentUrl: env.RUNTIME_AGENT_URL?.trim() || 'http://127.0.0.1:4102',
  };
}
