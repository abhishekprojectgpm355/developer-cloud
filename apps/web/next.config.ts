import type { NextConfig } from 'next';

const apiPort = process.env.API_PORT ?? '4000';
const upstream = new URL(process.env.INTERNAL_API_ORIGIN ?? `http://127.0.0.1:${apiPort}`);
if (!['http:', 'https:'].includes(upstream.protocol) || upstream.username || upstream.password ||
    upstream.pathname !== '/' || upstream.search || upstream.hash) {
  throw new Error('INTERNAL_API_ORIGIN must be an HTTP(S) origin without credentials or a path.');
}
const apiOrigin = upstream.origin;

const development = process.env.NODE_ENV === 'development';
const configuredBrowserApi = process.env.NEXT_PUBLIC_API_ORIGIN?.trim();
const browserApi = configuredBrowserApi && URL.canParse(configuredBrowserApi)
  ? new URL(configuredBrowserApi)
  : undefined;
const connectSources = ["'self'"];
if (browserApi && ['http:', 'https:'].includes(browserApi.protocol)) connectSources.push(browserApi.origin);

const configuredIssuer = process.env.KEYCLOAK_PUBLIC_URL?.trim();
const issuer = configuredIssuer && URL.canParse(configuredIssuer) ? new URL(configuredIssuer) : undefined;
const issuerSources = issuer && ['http:', 'https:'].includes(issuer.protocol)
  ? [issuer.origin]
  : ['http://127.0.0.1:8080', 'http://localhost:8080'];

const contentSecurityPolicy = (sources: string[]) => [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // Static Next.js pages include inline bootstrap scripts. Some UI controls use inline styles.
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  `connect-src ${sources.join(' ')}`,
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        source: '/:path((?!api(?:/|$)).*)',
        headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy(connectSources) }],
      },
      {
        source: '/oidc-demo/callback',
        headers: [{
          key: 'Content-Security-Policy',
          value: contentSecurityPolicy([...new Set([...connectSources, ...issuerSources])]),
        }],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/auth/:path*',
        destination: `${apiOrigin}/api/v1/auth/:path*`,
      },
      {
        source: '/api/v1/:path*',
        destination: `${apiOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
