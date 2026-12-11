'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Bot, KeyRound, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface ApiKeyItem {
  id: string;
  name: string;
  maskedKey: string;
  scopes: string[];
  projectId: string | null;
  environmentId: string | null;
  status: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface ServiceAccountItem {
  id: string;
  name: string;
  email: string;
  role: string;
  principalType: string;
  createdAt: string;
  keys: ApiKeyItem[];
}

interface SessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface SecurityInfo {
  emailVerified: boolean;
  mfaSupported: boolean;
  mfaStatus: string;
  accountStatus: string;
  activeSessions: number;
  recentSecurityActivity: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string;
    createdAt: string;
  }>;
}

export default function ProjectCredentialsPage() {
  const { projectId: projId } = useParams<{ projectId: string }>();
  const { activeWorkspace } = useDashboardUser();
  const wsId = activeWorkspace?.id ?? '';
  const [keys, setKeys] = React.useState<ApiKeyItem[]>([]);
  const [serviceAccounts, setServiceAccounts] = React.useState<ServiceAccountItem[]>([]);
  const [sessions, setSessions] = React.useState<SessionItem[]>([]);
  const [security, setSecurity] = React.useState<SecurityInfo | null>(null);

  const [name, setName] = React.useState('');
  const [scopesInput, setScopesInput] = React.useState('resources:read, databases:read');
  const [expiresInDays, setExpiresInDays] = React.useState('30');

  const [saName, setSaName] = React.useState('');
  const [saRole, setSaRole] = React.useState<'DEVELOPER' | 'VIEWER'>('DEVELOPER');
  const [saScopes, setSaScopes] = React.useState('resources:read, queues:read');

  const [revealedKey, setRevealedKey] = React.useState<string | null>(null);
  const [copiedKey, setCopiedKey] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    if (!wsId) return;
    try {
      const [keysRes, saRes, sessRes, secRes] = await Promise.all([
        fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/api-keys`, { credentials: 'include' }),
        fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/service-accounts`, { credentials: 'include' }),
        fetch('/api/v1/users/me/sessions', { credentials: 'include' }),
        fetch('/api/v1/users/me/security', { credentials: 'include' }),
      ]);
      if (!keysRes.ok) throw new Error(`HTTP ${keysRes.status}`);
      const list = (await keysRes.json()) as ApiKeyItem[];
      setKeys((Array.isArray(list) ? list : []).filter((k) => !k.projectId || k.projectId === projId));

      if (saRes.ok) {
        const sas = await saRes.json();
        setServiceAccounts(Array.isArray(sas) ? sas : []);
      }
      if (sessRes.ok) {
        const sData = await sessRes.json();
        setSessions(Array.isArray(sData.sessions) ? sData.sessions : []);
      }
      if (secRes.ok) {
        setSecurity(await secRes.json());
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load credentials');
    } finally {
      setLoading(false);
    }
  }, [wsId, projId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    setRevealedKey(null);
    try {
      const scopes = scopesInput.split(',').map((s) => s.trim()).filter(Boolean);
      const r = await fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/api-keys`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          projectId: projId,
          scopes,
          expiresInDays: Number(expiresInDays) || 30,
        }),
      });
      const payload = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(payload?.message || `HTTP ${r.status}`);
      if (payload.rawKey) setRevealedKey(payload.rawKey);
      setName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setBusy(false);
    }
  }

  async function handleRotate(id: string) {
    setBusy(true);
    setError(null);
    setRevealedKey(null);
    try {
      const r = await fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/api-keys/${encodeURIComponent(id)}/rotate`, {
        method: 'POST',
        credentials: 'include',
      });
      const payload = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(payload?.message || `HTTP ${r.status}`);
      if (payload.rawKey) setRevealedKey(payload.rawKey);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate API key');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(id: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/api-keys/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateServiceAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!saName.trim()) return;
    setBusy(true);
    setError(null);
    setRevealedKey(null);
    try {
      const scopes = saScopes.split(',').map((s) => s.trim()).filter(Boolean);
      const r = await fetch(`/api/v1/workspaces/${encodeURIComponent(wsId)}/service-accounts`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: saName.trim(),
          role: saRole,
          projectId: projId,
          scopes,
          expiresInDays: 30,
        }),
      });
      const payload = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(payload?.message || `HTTP ${r.status}`);
      if (payload.rawKey) setRevealedKey(payload.rawKey);
      setSaName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create service account');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeServiceAccount(id: string) {
    setBusy(true);
    try {
      const r = await fetch(
        `/api/v1/workspaces/${encodeURIComponent(wsId)}/service-accounts/${encodeURIComponent(id)}/revoke`,
        { method: 'POST', credentials: 'include' },
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke service account');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/v1/users/me/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">

      {loading && <p className="text-xs text-[var(--muted-foreground)]">Loading credentials &amp; identities...</p>}
      {error && <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-xs">{error}</div>}
      {revealedKey && (
        <div className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium">Copy this credential now — it will never be displayed again:</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(revealedKey);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 2000);
              }}
            >
              {copiedKey ? 'Copied!' : 'Copy key'}
            </Button>
          </div>
          <code className="block break-all rounded bg-[var(--background)] p-2 font-mono text-[11px]">
            {revealedKey}
          </code>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <KeyRound className="h-4 w-4" />
            Project Credentials &amp; Scoped API Keys
          </CardTitle>
          <CardDescription className="text-xs">
            Create, rotate, and revoke project-scoped API keys with least-privilege scopes and bounded TTL.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <form onSubmit={handleCreate} className="grid gap-2 sm:grid-cols-4">
            <Input
              placeholder="Key name (e.g. ci-deploy)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
              required
            />
            <Input
              placeholder="Scopes (comma-separated)"
              value={scopesInput}
              onChange={(e) => setScopesInput(e.target.value)}
              disabled={busy}
            />
            <Input
              type="number"
              min={1}
              max={90}
              placeholder="TTL days"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              disabled={busy}
            />
            <Button type="submit" size="sm" disabled={busy}>
              Create Scoped Key
            </Button>
          </form>

          {keys.length === 0 ? (
            <p className="text-[var(--muted-foreground)]">No project-scoped API keys yet.</p>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)]">
              {keys.map((k) => (
                <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <span>{k.name}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {k.status}
                      </Badge>
                      <code className="font-mono text-[11px] text-[var(--muted-foreground)]">{k.maskedKey}</code>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      Scopes: {k.scopes.join(', ')}
                      {k.lastUsedAt ? ` · Last used ${new Date(k.lastUsedAt).toLocaleString()}` : ' · Never used'}
                      {k.expiresAt ? ` · Expires ${new Date(k.expiresAt).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  {k.status === 'ACTIVE' && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRotate(k.id)}>
                        Rotate
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRevoke(k.id)}>
                        Revoke
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="h-4 w-4" />
            Service Accounts (Non-Human Identities)
          </CardTitle>
          <CardDescription className="text-xs">
            Dedicated non-human service identities with explicit workspace roles and scoped credentials.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <form onSubmit={handleCreateServiceAccount} className="grid gap-2 sm:grid-cols-4">
            <Input
              placeholder="Service account name (e.g. billing-worker)"
              value={saName}
              onChange={(e) => setSaName(e.target.value)}
              disabled={busy}
              required
            />
            <select
              aria-label="Service Account Role"
              value={saRole}
              onChange={(e) => setSaRole(e.target.value as 'DEVELOPER' | 'VIEWER')}
              disabled={busy}
              className="h-9 rounded border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
            >
              <option value="DEVELOPER">DEVELOPER</option>
              <option value="VIEWER">VIEWER</option>
            </select>
            <Input
              placeholder="Scopes (comma-separated)"
              value={saScopes}
              onChange={(e) => setSaScopes(e.target.value)}
              disabled={busy}
            />
            <Button type="submit" size="sm" disabled={busy}>
              Create Service Account
            </Button>
          </form>

          {serviceAccounts.length === 0 ? (
            <p className="text-[var(--muted-foreground)]">No service accounts provisioned in this workspace.</p>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)]">
              {serviceAccounts.map((sa) => (
                <div key={sa.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <span>{sa.name}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {sa.role}
                      </Badge>
                      <code className="font-mono text-[11px] text-[var(--muted-foreground)]">{sa.email}</code>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                      Active keys: {sa.keys.filter((k) => k.status === 'ACTIVE').length} · Created{' '}
                      {new Date(sa.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRevokeServiceAccount(sa.id)}>
                    Revoke Identity
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" />
            Account Security &amp; Active Sessions
          </CardTitle>
          <CardDescription className="text-xs">
            {security
              ? `Account status: ${security.accountStatus} · Email verified: ${security.emailVerified ? 'Yes' : 'No'} · MFA mode: ${security.mfaStatus}`
              : 'Manage active browser sessions and security activity.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {sessions.length > 0 && (
            <div className="divide-y divide-[var(--border)] rounded border border-[var(--border)]">
              {sessions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="font-mono">{s.id.slice(0, 12)}</span>
                      {s.isCurrent && <Badge variant="secondary" className="text-[10px]">Current</Badge>}
                    </div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">
                      {s.userAgent || 'Browser session'} · Expires {new Date(s.expiresAt).toLocaleString()}
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRevokeSession(s.id)}>
                      Revoke Session
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
