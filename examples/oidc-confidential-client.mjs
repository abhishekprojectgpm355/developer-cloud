import { createRemoteJWKSet, jwtVerify } from 'jose';
import http from 'node:http';

/**
 * Runnable Node.js Confidential OIDC Client + Protected API + Logout Example (Stage D3)
 *
 * Usage:
 *   OIDC_ISSUER=http://localhost:8080/realms/dc-realm-... \
 *   OIDC_CLIENT_ID=... \
 *   OIDC_CLIENT_SECRET=... \
 *   node examples/oidc-confidential-client.mjs
 *
 * Note: Uses standard OIDC endpoints (client_credentials or authorization_code + JWKS verification).
 */
const ISSUER = (process.env.OIDC_ISSUER ?? '').replace(/\/+$/, '');
const CLIENT_ID = process.env.OIDC_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET ?? '';

if (!ISSUER || !CLIENT_ID || !CLIENT_SECRET) {
  console.error('Set OIDC_ISSUER, OIDC_CLIENT_ID, and OIDC_CLIENT_SECRET to run this example.');
  process.exit(1);
}

// Restrict issuer to expected local Keycloak origin to avoid SSRF
const issuerUrl = new URL(ISSUER);
if (!['127.0.0.1', 'localhost'].includes(issuerUrl.hostname)) {
  throw new Error(`Refusing non-local issuer host: ${issuerUrl.hostname}`);
}

const discovery = await fetch(`${ISSUER}/.well-known/openid-connect-configuration`).then((r) => r.json());
const jwks = createRemoteJWKSet(new URL(discovery.jwks_uri));

async function verifyBearerToken(authHeader) {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7);
  const { payload } = await jwtVerify(token, jwks, {
    issuer: ISSUER,
    audience: [CLIENT_ID, 'account'],
  });
  return payload;
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/protected') {
    try {
      const claims = await verifyBearerToken(req.headers.authorization);
      if (!claims) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, sub: claims.sub, azp: claims.azp }));
    } catch (err) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid token' }));
    }
    return;
  }

  if (req.url === '/logout') {
    const logoutUrl = new URL(discovery.end_session_endpoint);
    logoutUrl.searchParams.set('client_id', CLIENT_ID);
    logoutUrl.searchParams.set('post_logout_redirect_uri', 'http://127.0.0.1:4500/');
    res.writeHead(302, { Location: logoutUrl.toString() });
    res.end();
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Confidential OIDC Demo Server. GET /protected with Bearer JWT or /logout.');
});

server.listen(4500, '127.0.0.1', () => {
  console.log('OIDC Protected API example listening on http://127.0.0.1:4500');
});
