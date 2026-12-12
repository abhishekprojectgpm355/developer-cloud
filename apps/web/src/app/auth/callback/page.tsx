'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function OidcCallbackPage() {
  const [status, setStatus] = React.useState<'loading' | 'verified' | 'error'>('loading');
  const [error, setError] = React.useState<string | null>(null);
  const [claims, setClaims] = React.useState<Record<string, unknown> | null>(null);
  const [logoutUrl, setLogoutUrl] = React.useState<string | null>(null);
  const [backPath, setBackPath] = React.useState('/dashboard/auth');

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const oauthError = params.get('error');
    const oauthErrorDesc = params.get('error_description');
    const rawTx = sessionStorage.getItem('oidc_pkce_tx');

    if (oauthError) {
      setStatus('error');
      setError(oauthErrorDesc || oauthError);
      return;
    }

    if (!code || !rawTx) {
      setStatus('error');
      setError('Missing authorization code or PKCE transaction state.');
      return;
    }

    const tx = JSON.parse(rawTx) as {
      issuerUrl: string;
      clientId: string;
      codeVerifier: string;
      state: string;
      redirectUri?: string;
      workspaceId: string;
      instanceId: string;
    };
    const instanceBackPath = `/dashboard/auth/${tx.instanceId}`;
    setBackPath(instanceBackPath);

    if (state !== tx.state) {
      setStatus('error');
      setError('OIDC state mismatch.');
      return;
    }

    (async () => {
      try {
        const redirectUri = tx.redirectUri || `${window.location.origin}/auth/callback`;
        const tokenRes = await fetch(`${tx.issuerUrl}/protocol/openid-connect/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: tx.clientId,
            code,
            redirect_uri: redirectUri,
            code_verifier: tx.codeVerifier,
          }).toString(),
        });

        if (!tokenRes.ok) {
          throw new Error(`Token exchange failed (${tokenRes.status})`);
        }
        const tokenData = (await tokenRes.json()) as {
          access_token: string;
          id_token?: string;
        };

        const verifyRes = await fetch(
          `/api/v1/workspaces/${tx.workspaceId}/app-auth/${tx.instanceId}/verify-token`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: tokenData.access_token }),
          },
        );
        if (!verifyRes.ok) {
          throw new Error(`JWKS token verification failed (${verifyRes.status})`);
        }
        const verified = (await verifyRes.json()) as Record<string, unknown>;
        setClaims(verified);

        const endSess = new URL(`${tx.issuerUrl}/protocol/openid-connect/logout`);
        if (tokenData.id_token) {
          endSess.searchParams.set('id_token_hint', tokenData.id_token);
        }
        endSess.searchParams.set('post_logout_redirect_uri', `${window.location.origin}${instanceBackPath}`);
        setLogoutUrl(endSess.toString());
        sessionStorage.removeItem('oidc_pkce_tx');
        setStatus('verified');
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : 'OIDC verification failed');
      }
    })();
  }, []);

  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {status === 'verified' ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            ) : status === 'error' ? (
              <AlertCircle className="h-5 w-5 text-destructive" />
            ) : null}
            OIDC Authorization Code + PKCE Verification
          </CardTitle>
          <CardDescription>
            Exchanges authorization code with PKCE S256 and verifies JWT signature via OIDC JWKS.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === 'loading' ? (
            <p className="text-sm text-muted-foreground">Exchanging code and verifying JWT...</p>
          ) : status === 'error' ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : (
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
              {JSON.stringify(claims, null, 2)}
            </pre>
          )}
          <div className="flex flex-wrap gap-2">
            <Link href={backPath}>
              <Button variant="outline" size="sm">
                Back to Auth Studio
              </Button>
            </Link>
            {logoutUrl ? (
              <a href={logoutUrl}>
                <Button variant="outline" size="sm">
                  <LogOut className="mr-1.5 h-3.5 w-3.5" />
                  End OIDC Session
                </Button>
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
