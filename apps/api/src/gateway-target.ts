const RUNTIME_SERVICE_PATH =
  /^\/api\/v1\/workspaces\/[a-zA-Z0-9_-]+\/(storage|caches|queues|secrets|auth-instances)(\/|$)/;
const RUNTIME_OIDC_PATH =
  /^\/realms\/dc-realm-[a-z0-9]+\/(\.well-known\/openid-configuration|protocol\/openid-connect\/(token|certs))$/;

export function resolveGatewayTarget(rawUrl: string, method: string): { path: string; target: 'api' | 'oidc' } | null {
  if (!rawUrl.startsWith('/') || /[^\x21-\x7e]|[#\\]/.test(rawUrl)) return null;

  const pathname = rawUrl.split('?', 1)[0]!;
  if (pathname.includes('//')) return null;
  for (const segment of pathname.split('/')) {
    try {
      const decoded = decodeURIComponent(segment);
      if (decoded === '.' || decoded === '..' || /[\x00-\x1f\x7f/%?#\\]/.test(decoded)) return null;
    } catch {
      return null;
    }
  }

  if (RUNTIME_SERVICE_PATH.test(pathname)) return { path: rawUrl, target: 'api' };
  if (RUNTIME_OIDC_PATH.test(pathname)) {
    const permitted = pathname.endsWith('/token') ? method === 'POST' : method === 'GET' || method === 'HEAD';
    if (permitted) return { path: rawUrl, target: 'oidc' };
  }
  return null;
}
