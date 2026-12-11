import type { IncomingHttpHeaders } from 'node:http';

const HOP_BY_HOP_HEADERS = [
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
];

export function getGatewayHeaders(headers: IncomingHttpHeaders, fromClient = false): IncomingHttpHeaders {
  const blocked = new Set(HOP_BY_HOP_HEADERS);
  const connection = headers.connection ?? '';
  for (const name of connection.split(',')) blocked.add(name.trim().toLowerCase());

  return Object.fromEntries(Object.entries(headers).filter(([name]) => {
    if (blocked.has(name)) return false;
    return !fromClient || !(name === 'cookie' || name === 'forwarded' || name === 'x-real-ip' ||
      name === 'x-devcloud-auth-client-ip' || name.startsWith('x-forwarded-'));
  }));
}
