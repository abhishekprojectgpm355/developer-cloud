'use client';

import * as React from 'react';
import { AlertCircle, Check, Copy, KeyRound, Plus, Shield, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  deleteIdentityProvider,
  upsertIdentityProvider,
  type AuthIdentityProviderItem,
} from '@/lib/app-auth-client';

interface IdentityProvidersPanelProps {
  workspaceId: string;
  instanceId: string;
  realmName: string;
  providers: AuthIdentityProviderItem[];
  canManageAdmin: boolean;
  onRefresh: () => void;
}

export function IdentityProvidersPanel({
  workspaceId,
  instanceId,
  realmName,
  providers,
  canManageAdmin,
  onRefresh,
}: IdentityProvidersPanelProps) {
  const [providerType, setProviderType] = React.useState<'GOOGLE' | 'GITHUB' | 'OIDC'>('GOOGLE');
  const [alias, setAlias] = React.useState('google');
  const [displayName, setDisplayName] = React.useState('Google');
  const [enabled, setEnabled] = React.useState(false);
  const [clientId, setClientId] = React.useState('');
  const [clientSecret, setClientSecret] = React.useState('');
  const [issuerUrl, setIssuerUrl] = React.useState('');
  const [authorizationUrl, setAuthorizationUrl] = React.useState('');
  const [tokenUrl, setTokenUrl] = React.useState('');
  const [jwksUrl, setJwksUrl] = React.useState('');
  const [scopes, setScopes] = React.useState('openid email profile');

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [copiedAlias, setCopiedAlias] = React.useState<string | null>(null);

  const expectedCallback = `http://127.0.0.1:8080/realms/${realmName}/broker/${alias || 'provider'}/endpoint`;

  function selectTemplate(type: 'GOOGLE' | 'GITHUB' | 'OIDC') {
    setProviderType(type);
    if (type === 'GOOGLE') {
      setAlias('google');
      setDisplayName('Google');
      setScopes('openid email profile');
    } else if (type === 'GITHUB') {
      setAlias('github');
      setDisplayName('GitHub');
      setScopes('user:email read:user');
    } else {
      setAlias('oidc-sso');
      setDisplayName('Enterprise OIDC');
      setScopes('openid email profile');
    }
    setClientId('');
    setClientSecret('');
  }

  function loadExisting(p: AuthIdentityProviderItem) {
    setProviderType(p.providerType);
    setAlias(p.alias);
    setDisplayName(p.displayName);
    setEnabled(p.enabled);
    setClientId(p.clientId);
    setClientSecret('');
    setIssuerUrl(p.issuerUrl ?? '');
    setAuthorizationUrl(p.authorizationUrl ?? '');
    setTokenUrl(p.tokenUrl ?? '');
    setJwksUrl(p.jwksUrl ?? '');
    setScopes(p.scopes);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await upsertIdentityProvider(workspaceId, instanceId, {
        providerType,
        alias,
        displayName,
        enabled,
        clientId,
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        ...(providerType === 'OIDC'
          ? { issuerUrl, authorizationUrl, tokenUrl, jwksUrl }
          : {}),
        scopes,
      });
      setClientSecret('');
      setNotice(`Saved ${displayName} (${alias}) identity provider configuration.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save identity provider');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(idpId: string) {
    setBusy(true);
    setError(null);
    try {
      await deleteIdentityProvider(workspaceId, instanceId, idpId);
      setNotice('Identity provider removed.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove identity provider');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4 w-4 text-primary" />
            Configured Identity Providers
          </CardTitle>
          <CardDescription>
            OIDC and OAuth identity brokering with encrypted write-only secrets and unverified email takeover protection.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {providers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No external identity providers configured on this realm yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{p.displayName}</span>
                      <Badge variant="secondary">{p.providerType}</Badge>
                      <Badge variant={p.enabled ? 'success' : 'warning'}>
                        {p.enabled ? 'ENABLED' : 'DISABLED'}
                      </Badge>
                      <span className="font-mono text-muted-foreground">alias: {p.alias}</span>
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      Callback: {p.callbackUrl}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(p.callbackUrl);
                        setCopiedAlias(p.alias);
                        setTimeout(() => setCopiedAlias(null), 1500);
                      }}
                    >
                      {copiedAlias === p.alias ? (
                        <Check className="mr-1 h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="mr-1 h-3 w-3" />
                      )}
                      Callback URL
                    </Button>
                    {canManageAdmin && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => loadExisting(p)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => void handleDelete(p.id)}
                          disabled={busy}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {canManageAdmin && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="h-4 w-4" />
                  Configure Identity Provider
                </CardTitle>
                <CardDescription>
                  Supply your own OAuth/OIDC credentials. Secrets are stored encrypted server-side and never displayed again.
                </CardDescription>
              </div>
              <div className="flex gap-1.5">
                {(['GOOGLE', 'GITHUB', 'OIDC'] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    size="sm"
                    variant={providerType === t ? 'default' : 'outline'}
                    onClick={() => selectTemplate(t)}
                  >
                    {t}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}

            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
              <p className="font-semibold text-foreground">Authorized Redirect / Callback URI</p>
              <code className="mt-1 block break-all font-mono text-[11px] text-primary">
                {expectedCallback}
              </code>
              <p className="mt-1 text-muted-foreground">
                Register this exact callback URL in your {providerType} OAuth app settings. External login requires valid developer-supplied credentials.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Provider Alias</Label>
                <Input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="google"
                  className="font-mono text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Display Name</Label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Google"
                  className="text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Client ID</Label>
                <Input
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="OAuth Client ID"
                  className="font-mono text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="flex items-center gap-1 text-xs">
                  <KeyRound className="h-3 w-3" />
                  Client Secret (write-only)
                </Label>
                <Input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="Enter secret (leave blank when editing to keep current)"
                  className="font-mono text-xs"
                />
              </div>

              {providerType === 'OIDC' && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Issuer URL (HTTPS)</Label>
                    <Input
                      value={issuerUrl}
                      onChange={(e) => setIssuerUrl(e.target.value)}
                      placeholder="https://idp.example.com"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Authorization URL (HTTPS)</Label>
                    <Input
                      value={authorizationUrl}
                      onChange={(e) => setAuthorizationUrl(e.target.value)}
                      placeholder="https://idp.example.com/oauth2/authorize"
                      className="font-mono text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Token URL (HTTPS)</Label>
                    <Input
                      value={tokenUrl}
                      onChange={(e) => setTokenUrl(e.target.value)}
                      placeholder="https://idp.example.com/oauth2/token"
                      className="font-mono text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">JWKS URL (HTTPS)</Label>
                    <Input
                      value={jwksUrl}
                      onChange={(e) => setJwksUrl(e.target.value)}
                      placeholder="https://idp.example.com/.well-known/jwks.json"
                      className="font-mono text-xs"
                      required
                    />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <Label className="text-xs">Scopes</Label>
                <Input
                  value={scopes}
                  onChange={(e) => setScopes(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  Enable provider on hosted login page
                </label>
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? 'Saving...' : 'Save Identity Provider'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
