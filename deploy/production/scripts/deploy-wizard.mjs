#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline/promises';
import { parseArgs } from 'node:util';

/**
 * Developer Cloud Production Deployment Wizard (Sprint 10F-A)
 * Generates and validates deploy/production/.env.production without exposing secrets in stdout
 * or modifying Windows host firewall/DNS settings.
 */
const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    'non-interactive': { type: 'boolean', default: false },
    domain: { type: 'string', default: 'example.com' },
    'acme-email': { type: 'string', default: 'ops@example.com' },
    'smtp-host': { type: 'string', default: 'smtp.example.com' },
    'restic-repo': { type: 'string', default: 's3:https://backup.example.com/devcloud' },
  },
});

const isDryRun = Boolean(values['dry-run']);
const outPath = path.resolve(process.cwd(), 'deploy/production/.env.production');

function validateDomain(d) {
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(d) &&
    !/(?:^|\.)(?:test|localhost|invalid|example)$/i.test(d);
}

async function main() {
  let baseDomain = String(values.domain || 'example.com').trim();
  let acmeEmail = String(values['acme-email'] || 'ops@example.com').trim();
  let smtpHost = String(values['smtp-host'] || 'smtp.example.com').trim();
  let resticRepo = String(values['restic-repo'] || 's3:https://backup.example.com/devcloud').trim();

  if (!values['non-interactive']) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      baseDomain = (await rl.question(`Primary base domain [${baseDomain}]: `)).trim() || baseDomain;
      acmeEmail = (await rl.question(`ACME TLS email [${acmeEmail}]: `)).trim() || acmeEmail;
      smtpHost = (await rl.question(`SMTP host [${smtpHost}]: `)).trim() || smtpHost;
      resticRepo = (await rl.question(`Offsite restic repository [${resticRepo}]: `)).trim() || resticRepo;
    } finally {
      rl.close();
    }
  }

  baseDomain = baseDomain.toLowerCase();
  if (!validateDomain(baseDomain) || (!isDryRun && /(?:^|\.)example\.(?:com|org|net)$/.test(baseDomain))) {
    console.error(`ERROR: Invalid production domain "${baseDomain}" (.test / localhost rejected).`);
    process.exit(1);
  }

  if ([acmeEmail, smtpHost, resticRepo].some((value) => /[\r\n]/.test(value))) {
    throw new Error('Deployment values must be single-line.');
  }

  const genSecret = () => randomBytes(32).toString('hex');
  const pgPass = genSecret();
  const migratorPass = genSecret();
  const valkeyPass = genSecret();

  const lines = [
    'PLATFORM_RELEASE_MODE=production',
    'NODE_ENV=production',
    `CONSOLE_DOMAIN=console.${baseDomain}`,
    `API_DOMAIN=api.${baseDomain}`,
    `WEB_BASE_URL=https://console.${baseDomain}`,
    `APP_BASE_URL=https://console.${baseDomain}`,
    `API_PUBLIC_URL=https://api.${baseDomain}/api/v1`,
    `ALLOWED_ORIGINS=https://console.${baseDomain}`,
    'TRUSTED_PROXY_HOPS=1',
    `APP_DOMAIN_SUFFIX=apps.${baseDomain}`,
    `STATIC_DOMAIN_SUFFIX=sites.${baseDomain}`,
    `STATIC_APPS_DOMAIN=sites.${baseDomain}`,
    `CONTAINER_APPS_DOMAIN=apps.${baseDomain}`,
    `ACME_EMAIL=${acmeEmail}`,
    'POSTGRES_DB=developer_cloud',
    'POSTGRES_USER=cloud_app',
    `POSTGRES_PASSWORD=${pgPass}`,
    `DATABASE_URL=postgresql://cloud_app:${pgPass}@postgres:5432/developer_cloud?schema=cloud`,
    `PRISMA_MIGRATION_DATABASE_URL=postgresql://cloud_migrator:${migratorPass}@postgres:5432/developer_cloud?schema=cloud`,
    'VALKEY_HOST=valkey',
    'VALKEY_PORT=6379',
    `VALKEY_PASSWORD=${valkeyPass}`,
    `BETTER_AUTH_SECRET=${genSecret()}`,
    `BETTER_AUTH_URL=https://console.${baseDomain}`,
    `CUSTOMER_CREDENTIAL_ENCRYPTION_KEY=${genSecret()}`,
    `STORAGE_PRESIGN_SECRET=${genSecret()}`,
    `SECRETS_MANAGER_ENCRYPTION_KEY=${genSecret()}`,
    `CONTAINER_ENV_ENCRYPTION_KEY=${genSecret()}`,
    `SERVICE_GATEWAY_TOKEN=${genSecret()}`,
    'ADMIN_MFA_ENFORCED=true',
    'BUILD_AGENT_URL=http://build-agent:4020',
    `BUILD_AGENT_TOKEN=${genSecret()}`,
    'RUNTIME_AGENT_URL=http://runtime-agent:4010',
    `RUNTIME_AGENT_TOKEN=${genSecret()}`,
    'REQUIRE_GVISOR=true',
    'CONTAINER_RUNTIME=runsc',
    'INVITE_ONLY_REGISTRATION=true',
    'SIMULATED_PAYMENTS_ENABLED=false',
    'UNTRUSTED_BUILDS_ENABLED=false',
    `SMTP_HOST=${smtpHost}`,
    'SMTP_PORT=587',
    `SMTP_FROM=noreply@${baseDomain}`,
    `RESTIC_REPOSITORY=${resticRepo}`,
  ];

  console.log(`Prepared production environment draft for *.${baseDomain} (${lines.length} entries; secrets redacted).`);
  if (isDryRun) {
    console.log('[DRY-RUN] No files written.');
    return;
  }

  if (existsSync(outPath)) {
    console.log(`Existing ${outPath} preserved.`);
    return;
  }
  writeFileSync(outPath, `${lines.join('\n')}\n`, { mode: 0o600, flag: 'wx' });
  console.log(`Wrote ${outPath} with mode 0600. Configure CUSTOMER_DATABASE_URL, PLATFORM_BACKUP_DIR and BACKUP_DESTINATION_URI before deployment.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
