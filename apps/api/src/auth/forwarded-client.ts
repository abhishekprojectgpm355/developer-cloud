import { BlockList, isIP } from 'node:net';

export const AUTH_CLIENT_IP_HEADER = 'x-devcloud-auth-client-ip';

function normalizedAddress(value: string): string {
  return value.trim().replace(/^::ffff:(?=\d+\.)/i, '');
}

export function createAuthClientAddressResolver(trustedCidrs: string) {
  const trusted = new BlockList();
  for (const entry of trustedCidrs.split(',').map((value) => value.trim()).filter(Boolean)) {
    const parts = entry.split('/');
    const address = normalizedAddress(parts[0]!);
    const family = isIP(address);
    const length = parts[1] === undefined ? (family === 4 ? 32 : 128) : Number(parts[1]);
    if (!family || parts.length > 2 || (parts[1] !== undefined && !/^\d+$/.test(parts[1])) ||
        !Number.isInteger(length) || length < 1 || length > (family === 4 ? 32 : 128)) {
      throw new Error('Invalid AUTH_TRUSTED_PROXY_CIDRS entry.');
    }
    trusted.addSubnet(address, length, family === 4 ? 'ipv4' : 'ipv6');
  }

  const isTrusted = (ip: string) => trusted.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');
  return (remoteAddress: string | undefined, forwardedFor: string | string[] | undefined): string | undefined => {
    const peer = normalizedAddress(remoteAddress ?? '');
    if (!isIP(peer)) return undefined;
    if (!isTrusted(peer) || typeof forwardedFor !== 'string' || forwardedFor.length > 2048) return peer;

    const hops = forwardedFor.split(',').map(normalizedAddress);
    for (let index = hops.length - 1; index >= 0; index--) {
      const hop = hops[index]!;
      if (!isIP(hop)) return peer;
      if (!isTrusted(hop)) return hop;
    }
    return peer;
  };
}
