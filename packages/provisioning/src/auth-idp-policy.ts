import { lookup } from 'node:dns/promises';
import net from 'node:net';

const blockedIPv4 = new net.BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) blockedIPv4.addSubnet(network, prefix);

const globalIPv6 = new net.BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');
const blockedIPv6 = new net.BlockList();
blockedIPv6.addSubnet('2001::', 23, 'ipv6');
blockedIPv6.addSubnet('2001:db8::', 32, 'ipv6');
blockedIPv6.addSubnet('2002::', 16, 'ipv6');
blockedIPv6.addSubnet('3fff::', 20, 'ipv6');

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return blockedIPv4.check(ip);
  return !net.isIPv6(ip) || !globalIPv6.check(ip, 'ipv6') || blockedIPv6.check(ip, 'ipv6');
}

/**
 * Validates external OIDC / IdP URLs with strict HTTPS and SSRF/private-network checks.
 */
export async function assertSafeExternalHttpsUrl(
  rawUrl: string,
  label: string,
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`${label} must be a valid URL`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use https://`);
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error(`${label} must not embed credentials or a fragment`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error(`${label} cannot target internal or loopback hostnames`);
  }
  if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
    throw new Error(`${label} cannot target private or metadata IP addresses`);
  }
  try {
    const records = await lookup(host, { all: true });
    if (records.length === 0) throw new Error('No addresses found');
    for (const rec of records) {
      if (isPrivateOrBlockedIp(rec.address)) {
        throw new Error(`${label} resolves to a blocked private or metadata IP`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked private')) {
      throw err;
    }
    throw new Error(`${label} hostname could not be safely resolved`);
  }
  return parsed.toString();
}

export interface RealmSecurityPolicyInput {
  passwordMinLength?: number;
  passwordRequireUpper?: boolean;
  passwordRequireLower?: boolean;
  passwordRequireDigit?: boolean;
  passwordRequireSpecial?: boolean;
  passwordHistoryCount?: number;
  verifyEmail?: boolean;
  registrationAllowed?: boolean;
  bruteForceProtected?: boolean;
  failureFactor?: number;
  maxDeltaTimeSeconds?: number;
  waitIncrementSeconds?: number;
  totpEnabled?: boolean;
  ssoSessionIdleTimeoutSec?: number;
  ssoSessionMaxLifespanSec?: number;
  accessTokenLifespanSec?: number;
  confirmLockoutRisk?: boolean;
}

export interface ValidatedRealmSecurityPolicy {
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireLower: boolean;
  passwordRequireDigit: boolean;
  passwordRequireSpecial: boolean;
  passwordHistoryCount: number;
  verifyEmail: boolean;
  registrationAllowed: boolean;
  bruteForceProtected: boolean;
  failureFactor: number;
  maxDeltaTimeSeconds: number;
  waitIncrementSeconds: number;
  totpEnabled: boolean;
  ssoSessionIdleTimeoutSec: number;
  ssoSessionMaxLifespanSec: number;
  accessTokenLifespanSec: number;
}

export function validateSecurityPolicyInput(
  raw: RealmSecurityPolicyInput,
): ValidatedRealmSecurityPolicy {
  const clampInt = (val: unknown, def: number, min: number, max: number, label: string) => {
    if (val === undefined || val === null) return def;
    const n = Number(val);
    if (!Number.isFinite(n) || Math.floor(n) !== n) {
      throw new Error(`${label} must be an integer`);
    }
    if (n < min || n > max) {
      throw new Error(`${label} must be between ${min} and ${max}`);
    }
    return n;
  };

  const ssoSessionIdleTimeoutSec = clampInt(
    raw.ssoSessionIdleTimeoutSec,
    1800,
    300,
    86400,
    'ssoSessionIdleTimeoutSec',
  );
  const ssoSessionMaxLifespanSec = clampInt(
    raw.ssoSessionMaxLifespanSec,
    36000,
    600,
    259200,
    'ssoSessionMaxLifespanSec',
  );
  if (ssoSessionIdleTimeoutSec > ssoSessionMaxLifespanSec) {
    throw new Error('ssoSessionIdleTimeoutSec cannot exceed ssoSessionMaxLifespanSec');
  }

  return {
    passwordMinLength: clampInt(raw.passwordMinLength, 12, 8, 64, 'passwordMinLength'),
    passwordRequireUpper: raw.passwordRequireUpper ?? true,
    passwordRequireLower: raw.passwordRequireLower ?? true,
    passwordRequireDigit: raw.passwordRequireDigit ?? true,
    passwordRequireSpecial: raw.passwordRequireSpecial ?? false,
    passwordHistoryCount: clampInt(raw.passwordHistoryCount, 0, 0, 12, 'passwordHistoryCount'),
    verifyEmail: raw.verifyEmail ?? false,
    registrationAllowed: raw.registrationAllowed ?? false,
    bruteForceProtected: raw.bruteForceProtected ?? true,
    failureFactor: clampInt(raw.failureFactor, 10, 3, 50, 'failureFactor'),
    maxDeltaTimeSeconds: clampInt(raw.maxDeltaTimeSeconds, 900, 60, 86400, 'maxDeltaTimeSeconds'),
    waitIncrementSeconds: clampInt(raw.waitIncrementSeconds, 60, 30, 3600, 'waitIncrementSeconds'),
    totpEnabled: raw.totpEnabled ?? false,
    ssoSessionIdleTimeoutSec,
    ssoSessionMaxLifespanSec,
    accessTokenLifespanSec: clampInt(
      raw.accessTokenLifespanSec,
      300,
      60,
      3600,
      'accessTokenLifespanSec',
    ),
  };
}
