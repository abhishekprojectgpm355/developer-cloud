'use client';

import * as React from 'react';
import { Check, Code2, Copy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { AuthIntegrationGuideResponse } from '@/lib/app-auth-client';

interface IntegrationGuidePanelProps {
  guide: AuthIntegrationGuideResponse | null;
}

export function IntegrationGuidePanel({ guide }: IntegrationGuidePanelProps) {
  const [framework, setFramework] = React.useState<'react' | 'nextjs' | 'express' | 'nestjs' | 'oidc'>('react');
  const [copied, setCopied] = React.useState(false);

  if (!guide) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Loading Developer Integration Center...
        </CardContent>
      </Card>
    );
  }

  const primaryClient = guide.clients[0];
  const clientId = primaryClient?.clientId ?? '<your-client-id>';
  const redirectUri = primaryClient?.redirectUris[0] ?? 'http://127.0.0.1:5173/auth/callback';

  const snippets: Record<typeof framework, string> = {
    react: `// React + Vite (Authorization Code + PKCE — no client secret in browser)
const AUTH_CONFIG = {
  issuer: "${guide.issuerUrl}",
  clientId: "${clientId}",
  redirectUri: "${redirectUri}",
  scope: "openid profile email",
};`,
    nextjs: `// Next.js (.env.local — keep confidential client secrets server-side only)
OIDC_ISSUER="${guide.issuerUrl}"
OIDC_DISCOVERY_URL="${guide.discoveryUrl}"
OIDC_CLIENT_ID="${clientId}"
OIDC_REDIRECT_URI="${redirectUri}"`,
    express: `// Node.js + Express (openid-client / server-side token exchange)
const issuer = await client.discovery(
  new URL("${guide.issuerUrl}"),
  process.env.OIDC_CLIENT_ID,
  process.env.OIDC_CLIENT_SECRET, // Confidential client only
);`,
    nestjs: `// NestJS JWT / JWKS verification (validate iss, aud, exp, and RS256 signature)
// JWKS URI: ${guide.jwksEndpoint}
// Expected Issuer: ${guide.issuerUrl}`,
    oidc: `# Generic OIDC Endpoints
ISSUER=${guide.issuerUrl}
DISCOVERY=${guide.discoveryUrl}
AUTHORIZATION_ENDPOINT=${guide.authorizationEndpoint}
TOKEN_ENDPOINT=${guide.tokenEndpoint}
JWKS_ENDPOINT=${guide.jwksEndpoint}
LOGOUT_ENDPOINT=${guide.logoutEndpoint}`,
  };

  async function copySnippet() {
    await navigator.clipboard.writeText(snippets[framework]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Code2 className="h-4 w-4 text-primary" />
            Realm OIDC Endpoints
          </CardTitle>
          <CardDescription>
            Live endpoints for <code className="font-mono">{guide.realmName}</code>. Validate issuer, audience, signature (JWKS), expiry, state, and nonce on every login.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
          {[
            ['Issuer URL', guide.issuerUrl],
            ['Discovery URL', guide.discoveryUrl],
            ['Authorization Endpoint', guide.authorizationEndpoint],
            ['Token Endpoint', guide.tokenEndpoint],
            ['JWKS Endpoint', guide.jwksEndpoint],
            ['Logout Endpoint', guide.logoutEndpoint],
          ].map(([label, url]) => (
            <div key={label} className="rounded border border-border p-2.5">
              <div className="text-muted-foreground">{label}</div>
              <div className="mt-0.5 break-all font-mono text-[11px] text-foreground">{url}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Framework Quickstarts</CardTitle>
            <CardDescription>
              Use Authorization Code + PKCE for public clients; never place client secrets in frontend code.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['react', 'React + Vite'],
                ['nextjs', 'Next.js'],
                ['express', 'Node.js + Express'],
                ['nestjs', 'NestJS'],
                ['oidc', 'Generic OIDC'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFramework(id)}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  framework === id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="outline" onClick={copySnippet}>
              {copied ? (
                <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="mr-1.5 h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy Snippet'}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs">
            {snippets[framework]}
          </pre>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Configured OIDC Clients</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {guide.clients.length === 0 ? (
            <p className="text-muted-foreground">No OIDC clients registered yet.</p>
          ) : (
            guide.clients.map((c) => (
              <div key={c.id} className="rounded border border-border p-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.name}</span>
                  <Badge variant="secondary">{c.clientType}</Badge>
                  <span className="font-mono text-muted-foreground">{c.clientId}</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                  Redirect URIs: {c.redirectUris.join(', ')}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
