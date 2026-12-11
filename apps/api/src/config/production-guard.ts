export type ReleaseSecurityTier =
  | 'local_development'
  | 'production_staging'
  | 'restricted_trusted_production'
  | 'qualified_untrusted_production';

function isPublicHttpsUrl(value: string, originOnly = false): boolean {
  if (!URL.canParse(value) || /[?#]/.test(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname) &&
    !/(?:^|\.)(?:test|localhost|local|internal|invalid|example|example\.(?:com|org|net))$/i.test(url.hostname) &&
    (!originOnly || url.pathname === '/');
}

export function getReleaseSecurityTier(env: NodeJS.ProcessEnv = process.env): ReleaseSecurityTier {
  if (env.PLATFORM_RELEASE_MODE !== 'production' && env.NODE_ENV !== 'production') {
    return 'local_development';
  }
  if (env.PRODUCTION_TIER === 'staging') {
    return 'production_staging';
  }
  if (env.ALLOW_UNTRUSTED_PUBLIC_WORKLOADS === 'true') {
    return 'qualified_untrusted_production';
  }
  return 'restricted_trusted_production';
}

/**
 * Fail-closed production release configuration guard (Sprint 36-37).
 * Rejects unsafe development defaults, missing secrets, or insecure isolation
 * when PLATFORM_RELEASE_MODE=production (or NODE_ENV=production).
 */
export function validateProductionReleaseConfig(env: NodeJS.ProcessEnv = process.env): string[] {
  const errors: string[] = [];
  const tier = getReleaseSecurityTier(env);

  if (env.PLATFORM_RELEASE_MODE !== 'production') {
    errors.push('PLATFORM_RELEASE_MODE must be "production" in production runtime.');
  }

  const requiredSecrets = [
    'BETTER_AUTH_SECRET',
    'CUSTOMER_CREDENTIAL_ENCRYPTION_KEY',
    'SECRETS_MANAGER_ENCRYPTION_KEY',
    'CONTAINER_ENV_ENCRYPTION_KEY',
    'STORAGE_PRESIGN_SECRET',
    'BUILD_AGENT_TOKEN',
    'RUNTIME_AGENT_TOKEN',
    'SERVICE_GATEWAY_TOKEN',
  ];
  for (const key of requiredSecrets) {
    const val = env[key]?.trim() ?? '';
    if (val.length < 32 || /replace|default|devcloud-local|changeme|example/i.test(val)) {
      errors.push(`${key} must be a non-default secret of at least 32 characters in production.`);
    }
  }

  for (const key of ['CUSTOMER_CREDENTIAL_ENCRYPTION_KEY', 'SECRETS_MANAGER_ENCRYPTION_KEY', 'CONTAINER_ENV_ENCRYPTION_KEY']) {
    const value = env[key]?.trim() ?? '';
    const hex = /^[a-f0-9]{64}$/i.test(value);
    const base64 = /^[A-Za-z0-9+/_-]{43}=?$/.test(value) && Buffer.from(value, 'base64').length === 32;
    if (!hex && !base64) {
      errors.push(`${key} must encode 32 bytes as hex or base64.`);
    }
  }

  for (const dbKey of ['DATABASE_URL', 'CUSTOMER_DATABASE_URL']) {
    const dbUrl = env[dbKey]?.trim() ?? '';
    if (!dbUrl || !/^postgres(ql)?:\/\//i.test(dbUrl) || /replace|devcloud-local|sh_local_dev|password@/i.test(dbUrl)) {
      errors.push(`${dbKey} must be a non-default PostgreSQL connection URI in production.`);
    }
  }

  if (env.SIMULATED_PAYMENTS_ENABLED === 'true') {
    errors.push('SIMULATED_PAYMENTS_ENABLED must be false in production.');
  }
  if (env.BILLING_SANDBOX_ADAPTER_ENABLED === 'true') {
    errors.push('BILLING_SANDBOX_ADAPTER_ENABLED must be false in production.');
  }
  if (env.UNTRUSTED_BUILDS_ENABLED === 'true') {
    errors.push('UNTRUSTED_BUILDS_ENABLED must remain false until isolated build nodes are qualified.');
  }
  if (env.ALLOW_UNTRUSTED_PUBLIC_WORKLOADS === 'true' && env.GVISOR_QUALIFIED !== 'true') {
    errors.push(
      'ALLOW_UNTRUSTED_PUBLIC_WORKLOADS cannot be enabled until GVISOR_QUALIFIED=true is established by Linux security qualification.',
    );
  }
  if (tier === 'qualified_untrusted_production' && env.REQUIRE_GVISOR !== 'true') {
    errors.push('qualified_untrusted_production tier requires REQUIRE_GVISOR=true.');
  }
  if (env.ADMIN_MFA_ENFORCED !== 'true') {
    errors.push('ADMIN_MFA_ENFORCED must be true in production.');
  }
  if (env.REQUIRE_GVISOR !== 'true') {
    errors.push('REQUIRE_GVISOR must be true in production.');
  }
  if ((env.CONTAINER_RUNTIME?.trim() || 'runsc') !== 'runsc') {
    errors.push('CONTAINER_RUNTIME must be "runsc" when REQUIRE_GVISOR=true.');
  }
  if (!env.BUILD_AGENT_URL?.trim()) {
    errors.push('BUILD_AGENT_URL is required in production (API cannot run Docker directly).');
  }
  if (!env.RUNTIME_AGENT_URL?.trim()) {
    errors.push('RUNTIME_AGENT_URL is required in production.');
  }

  const appOrigin = env.APP_BASE_URL?.trim() || env.PUBLIC_APP_ORIGIN?.trim() || '';
  if (!isPublicHttpsUrl(appOrigin, true)) {
    errors.push('APP_BASE_URL / PUBLIC_APP_ORIGIN must be a public HTTPS origin.');
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowedOrigins.length === 0 || allowedOrigins.some((origin) => !isPublicHttpsUrl(origin, true))) {
    errors.push('ALLOWED_ORIGINS must contain only public HTTPS origins in production.');
  }

  const proxyHops = Number(env.TRUSTED_PROXY_HOPS ?? '0');
  if (!Number.isInteger(proxyHops) || proxyHops < 1) {
    errors.push('TRUSTED_PROXY_HOPS must be an integer >= 1 in production.');
  }

  const issuerUrl = env.KEYCLOAK_ISSUER_URL?.trim() || env.OIDC_ISSUER_URL?.trim() || '';
  if (issuerUrl && !isPublicHttpsUrl(issuerUrl)) {
    errors.push('KEYCLOAK_ISSUER_URL must be a public HTTPS URL in production.');
  }

  if (!env.BACKUP_DESTINATION_URI?.trim() || /replace|example/i.test(env.BACKUP_DESTINATION_URI)) {
    errors.push('BACKUP_DESTINATION_URI must be configured in production.');
  }
  if (!env.PLATFORM_BACKUP_DIR?.trim()) {
    errors.push('PLATFORM_BACKUP_DIR must be explicitly configured in production (must not rely on process.cwd()).');
  }

  if (env.EMAIL_DELIVERY_ENABLED === 'true') {
    if (!env.SMTP_HOST?.trim() || !env.SMTP_FROM?.trim()) {
      errors.push('SMTP_HOST and SMTP_FROM are required when EMAIL_DELIVERY_ENABLED=true.');
    }
  }

  for (const domainKey of ['CONSOLE_DOMAIN', 'API_DOMAIN', 'STATIC_APPS_DOMAIN', 'CONTAINER_APPS_DOMAIN']) {
    const d = env[domainKey]?.trim() ?? '';
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(d) ||
        /(?:^|\.)(?:example\.(?:com|org|net)|test|localhost|invalid|example)$/i.test(d)) {
      errors.push(`${domainKey} must be a real authorized domain in production.`);
    }
  }

  for (const urlKey of ['BETTER_AUTH_URL', 'WEB_BASE_URL', 'API_PUBLIC_URL']) {
    const u = env[urlKey]?.trim();
    const domain = env[urlKey === 'API_PUBLIC_URL' ? 'API_DOMAIN' : 'CONSOLE_DOMAIN']?.trim().toLowerCase();
    const expected = domain ? `https://${domain}${urlKey === 'API_PUBLIC_URL' ? '/api/v1' : ''}` : undefined;
    if (!u || !expected || u.replace(/\/$/, '') !== expected) {
      errors.push(`${urlKey} must match its configured public HTTPS endpoint in production.`);
    }
  }

  return errors;
}

export function assertProductionReleaseConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (env.PLATFORM_RELEASE_MODE !== 'production' && env.NODE_ENV !== 'production') {
    return;
  }
  const errors = validateProductionReleaseConfig(env);
  if (errors.length > 0) {
    throw new Error(`Production startup blocked by fail-closed configuration check:\n- ${errors.join('\n- ')}`);
  }
}

if (typeof require !== 'undefined' && require.main === module) {
  const errors = validateProductionReleaseConfig(process.env);
  if (errors.length > 0) {
    console.error(`Production configuration validation FAILED (${errors.length} issue(s)):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('Production configuration validation PASSED.');
}
