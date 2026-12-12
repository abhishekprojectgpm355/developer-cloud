'use client';

import * as React from 'react';
import Link from 'next/link';
import { BookOpen, Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CodeBlock } from '@/components/ui/code-block';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import {
  createDeveloperApiKey,
  listApiKeyScopes,
  listDeveloperApiKeys,
  revokeDeveloperApiKey,
  type ApiKeyScopeOption,
  type DeveloperApiKeySummary,
} from '@/lib/api-keys-client';
import { getProject, listProjects, type EnvironmentItem, type ProjectSummary } from '@/lib/workspace-client';

const DEFAULT_SCOPES = ['workspace:read', 'projects:read', 'resources:read'];

export function ApiKeysManager() {
  const { activeWorkspace } = useDashboardUser();
  const [keys, setKeys] = React.useState<DeveloperApiKeySummary[]>([]);
  const [scopeOptions, setScopeOptions] = React.useState<ApiKeyScopeOption[]>([]);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');
  const [expiresInDays, setExpiresInDays] = React.useState('90');
  const [selectedScopes, setSelectedScopes] = React.useState<string[]>(DEFAULT_SCOPES);
  const [creating, setCreating] = React.useState(false);

  const [revealedRawKey, setRevealedRawKey] = React.useState<string | null>(null);
  const [revealedWarning, setRevealedWarning] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = React.useState<string | null>(null);
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [guideService, setGuideService] = React.useState<
    'overview' | 'databases' | 'storage' | 'cache' | 'queues' | 'schedules' | 'secrets' | 'app-auth' | 'containers'
  >('overview');
  const [testApiKey, setTestApiKey] = React.useState('');
  const [testingKey, setTestingKey] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ ok: boolean; payload: unknown } | null>(null);

  const workspaceId = activeWorkspace?.id ?? '';
  const canManageKeys =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const [keyList, scopes, projectList] = await Promise.all([
        listDeveloperApiKeys(workspaceId),
        listApiKeyScopes(workspaceId),
        listProjects(workspaceId),
      ]);
      setKeys(keyList);
      setScopeOptions(scopes);
      setProjects(projectList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load API keys.');
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  React.useEffect(() => {
    setRevealedRawKey(null);
    setRevealedWarning(null);
    setConfirmRevokeId(null);
    setProjectId('');
    setEnvironmentId('');
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    if (!workspaceId || !projectId) {
      setEnvironments([]);
      setEnvironmentId('');
      return;
    }
    let cancelled = false;
    void getProject(workspaceId, projectId)
      .then((detail) => {
        if (!cancelled) {
          setEnvironments(detail.environments ?? []);
          setEnvironmentId('');
        }
      })
      .catch(() => {
        if (!cancelled) setEnvironments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, projectId]);

  function toggleScope(scope: string) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!workspaceId) return;
    setError(null);
    if (selectedScopes.length === 0) {
      setError('Select at least one permission scope.');
      return;
    }
    setCreating(true);
    try {
      const days = expiresInDays === 'never' ? undefined : Number(expiresInDays);
      const res = await createDeveloperApiKey(workspaceId, {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(projectId ? { projectId } : {}),
        ...(environmentId ? { environmentId } : {}),
        scopes: selectedScopes,
        ...(days ? { expiresInDays: days } : {}),
      });
      setRevealedRawKey(res.rawKey);
      setRevealedWarning(res.warning);
      setCopied(false);
      setName('');
      setDescription('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopyRawKey() {
    if (!revealedRawKey) return;
    try {
      await navigator.clipboard.writeText(revealedRawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard write failed; copy the key manually from the banner.');
    }
  }

  async function handleRevoke(keyId: string) {
    if (!workspaceId) return;
    setRevokingId(keyId);
    setError(null);
    try {
      await revokeDeveloperApiKey(workspaceId, keyId);
      setConfirmRevokeId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key.');
    } finally {
      setRevokingId(null);
    }
  }

  if (!activeWorkspace) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>API Keys</CardTitle>
          <CardDescription>Select or create a workspace to manage API keys.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <KeyRound className="h-6 w-6 text-[var(--primary)]" />
            API Keys
          </h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">
            Scoped programmatic credentials for <span className="font-medium text-[var(--foreground)]">{activeWorkspace.name}</span> ({activeWorkspace.role}).
          </p>
        </div>
        <Link href="/docs">
          <Button variant="outline" className="gap-2">
            <BookOpen className="h-4 w-4" />
            Developer Docs & SDK
          </Button>
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          {error}
        </div>
      )}

      {revealedRawKey && (
        <Card className="border-amber-500/50 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <ShieldAlert className="h-5 w-5" />
              Save Your New API Key Now
            </CardTitle>
            <CardDescription>
              {revealedWarning ?? 'This raw API key is shown only once and cannot be retrieved after you leave or reload.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <code
                data-testid="revealed-api-key"
                className="flex-1 min-w-0 break-all rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-xs"
              >
                {revealedRawKey}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={handleCopyRawKey} className="gap-1.5">
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRevealedRawKey(null);
                  setRevealedWarning(null);
                }}
              >
                Dismiss
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {canManageKeys ? (
        <Card>
          <CardHeader>
            <CardTitle>Create API Key</CardTitle>
            <CardDescription>
              Keys are SHA-256 hashed at rest, rate-limited (120 req/min), and bounded by your workspace role.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="api-key-name">Key name</Label>
                  <Input
                    id="api-key-name"
                    placeholder="e.g. CI Deploy Key"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="api-key-expiry">Expiration</Label>
                  <select
                    id="api-key-expiry"
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 text-sm"
                  >
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">365 days</option>
                    <option value="never">No expiration</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="api-key-description">Description (optional)</Label>
                <Input
                  id="api-key-description"
                  placeholder="Used by automation scripts or local CLI"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={240}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="api-key-project">Project restriction (optional)</Label>
                  <select
                    id="api-key-project"
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 text-sm"
                  >
                    <option value="">All workspace projects</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="api-key-environment">Environment restriction (optional)</Label>
                  <select
                    id="api-key-environment"
                    value={environmentId}
                    onChange={(e) => setEnvironmentId(e.target.value)}
                    disabled={!projectId}
                    className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 text-sm disabled:opacity-50"
                  >
                    <option value="">All environments in project</option>
                    {environments.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.name} ({env.slug})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Permission Scopes ({selectedScopes.length} selected)</Label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const allowed = new Set(scopeOptions.map((o) => o.scope));
                        setSelectedScopes(
                          [
                            'workspace:read',
                            'projects:read',
                            'resources:read',
                            'storage:read',
                            'databases:read',
                            'app-auth:read',
                            'static-hosting:read',
                            'containers:read',
                            'billing:read',
                          ].filter((s) => allowed.has(s)),
                        );
                      }}
                    >
                      Read-only
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const allowed = new Set(scopeOptions.map((o) => o.scope));
                        setSelectedScopes(
                          [
                            'workspace:read',
                            'projects:read',
                            'resources:read',
                            'resources:create',
                            'storage:read',
                            'storage:write',
                            'static-hosting:read',
                            'static-hosting:deploy',
                            'containers:read',
                            'containers:deploy',
                            'containers:operate',
                            'containers:logs',
                          ].filter((s) => allowed.has(s)),
                        );
                      }}
                    >
                      Deploy
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedScopes(DEFAULT_SCOPES)}
                    >
                      Custom / Reset
                    </Button>
                  </div>
                </div>
                <div className="space-y-3 rounded-lg border border-[var(--border)] p-3 max-h-72 overflow-y-auto">
                  {Object.entries(
                    scopeOptions.reduce<Record<string, typeof scopeOptions>>((acc, opt) => {
                      const prefix = opt.scope.split(':')[0] ?? 'other';
                      const group =
                        ['workspace', 'projects', 'resources'].includes(prefix)
                          ? 'Workspace & Resources'
                          : ['databases', 'storage', 'app-auth'].includes(prefix)
                            ? 'Databases, Storage & Auth'
                            : ['static-hosting', 'containers'].includes(prefix)
                              ? 'Hosting'
                              : ['cache', 'queues', 'schedules'].includes(prefix)
                                ? 'Cache, Queues & Schedules'
                                : 'CI/CD, Secrets, Observability & Billing';
                      (acc[group] ??= []).push(opt);
                      return acc;
                    }, {}),
                  ).map(([groupLabel, groupOpts]) => (
                    <div key={groupLabel} className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                        {groupLabel}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {groupOpts.map((opt) => {
                          const checked = selectedScopes.includes(opt.scope);
                          return (
                            <label
                              key={opt.scope}
                              className="flex items-start gap-2 rounded-md p-1.5 text-xs hover:bg-[var(--muted)]/50 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleScope(opt.scope)}
                                className="mt-0.5"
                              />
                              <span>
                                <span className="font-medium text-[var(--foreground)] block">
                                  {opt.description}
                                </span>
                                <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                                  {opt.scope}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <Button type="submit" disabled={creating} className="gap-1.5">
                <Plus className="h-4 w-4" />
                {creating ? 'Creating API Key...' : 'Create API Key'}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6 text-sm text-[var(--muted-foreground)]">
            Your workspace role ({activeWorkspace.role}) is read-only. Ask an Owner, Admin, or Developer to issue an API key.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Existing API Keys</CardTitle>
          <CardDescription>
            Raw secrets are never stored or re-displayed. Revoke compromised or unused keys immediately.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-[var(--muted-foreground)]">Loading API keys...</p>
          ) : keys.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              No API keys created for this workspace yet.
            </p>
          ) : (
            <div className="space-y-3">
              {keys.map((key) => {
                const isRevoked = Boolean(key.revokedAt);
                const isExpired = Boolean(key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now());
                const statusLabel = isRevoked ? 'REVOKED' : isExpired ? 'EXPIRED' : 'ACTIVE';
                return (
                  <div
                    key={key.id}
                    className="rounded-lg border border-[var(--border)] p-4 flex flex-wrap items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{key.name}</span>
                        <Badge variant={isRevoked || isExpired ? 'secondary' : 'success'}>
                          {statusLabel}
                        </Badge>
                        <code className="text-xs font-mono text-[var(--muted-foreground)]">
                          {key.keyPrefix}••••
                        </code>
                      </div>
                      {key.description && (
                        <p className="text-xs text-[var(--muted-foreground)]">{key.description}</p>
                      )}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {key.scopes.map((scope) => (
                          <Badge key={scope} variant="secondary" className="font-mono text-[10px]">
                            {scope}
                          </Badge>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-4 text-xs text-[var(--muted-foreground)] pt-1">
                        <span>Created: {new Date(key.createdAt).toLocaleString()}</span>
                        <span>
                          Last used: {key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : 'Never'}
                        </span>
                        <span>
                          Expires: {key.expiresAt ? new Date(key.expiresAt).toLocaleDateString() : 'Never'}
                        </span>
                        {key.projectId && <span className="font-mono">Project: {key.projectId}</span>}
                        {key.environmentId && <span className="font-mono">Env: {key.environmentId}</span>}
                      </div>
                    </div>

                    {!isRevoked && canManageKeys && (
                      <div className="flex items-center gap-2">
                        {confirmRevokeId === key.id ? (
                          <>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={revokingId === key.id}
                              onClick={() => handleRevoke(key.id)}
                            >
                              {revokingId === key.id ? 'Revoking...' : 'Confirm Revoke'}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmRevokeId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="gap-1.5 text-red-500 hover:text-red-600"
                            onClick={() => setConfirmRevokeId(key.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Revoke
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Direct Project API Setup &amp; SDK Integration</CardTitle>
              <CardDescription>
                Connect any external backend, script, or frontend directly to Developer Cloud services via REST API or @cloud/sdk.
              </CardDescription>
            </div>
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--muted)]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              OpenAPI 3.1 Spec
            </a>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 min-w-0">
          <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/20 p-3">
            <div className="text-xs font-medium">Test Direct API Key Connection (GET /api/v1/whoami)</div>
            <div className="flex flex-wrap gap-2">
              <Input
                type="password"
                placeholder="Paste dcloud_live_... key (not stored in browser)"
                value={testApiKey}
                onChange={(e) => setTestApiKey(e.target.value)}
                className="max-w-md font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={testingKey || !testApiKey.trim()}
                onClick={async () => {
                  setTestingKey(true);
                  setTestResult(null);
                  try {
                    const r = await fetch('/api/v1/whoami', {
                      headers: { Authorization: `Bearer ${testApiKey.trim()}` },
                    });
                    const data = await r.json().catch(() => ({}));
                    setTestResult({ ok: r.ok, payload: data });
                  } catch (err) {
                    setTestResult({ ok: false, payload: { message: err instanceof Error ? err.message : 'Request failed' } });
                  } finally {
                    setTestingKey(false);
                  }
                }}
              >
                {testingKey ? 'Verifying...' : 'Verify API Connection'}
              </Button>
            </div>
            {testResult && (
              <pre
                className={`overflow-x-auto rounded border p-2 font-mono text-[11px] ${
                  testResult.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-red-500/40 bg-red-500/10'
                }`}
              >
                {JSON.stringify(testResult.payload, null, 2)}
              </pre>
            )}
          </div>

          <CodeBlock
            language="bash"
            title="Project .env Configuration"
            code={`DEVCLOUD_API_URL="http://127.0.0.1:4000"
DEVCLOUD_WORKSPACE_ID="${workspaceId}"${projectId ? `\nDEVCLOUD_PROJECT_ID="${projectId}"` : ''}
DEVCLOUD_API_KEY="dcloud_live_..."`}
          />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="api-guide-service" className="text-xs font-medium">
                Select Service Integration Snippet:
              </Label>
              <select
                id="api-guide-service"
                value={guideService}
                onChange={(e) => setGuideService(e.target.value as typeof guideService)}
                className="h-8 rounded border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
              >
                <option value="overview">REST Auth &amp; Health</option>
                <option value="databases">PostgreSQL Databases</option>
                <option value="storage">Object Storage</option>
                <option value="cache">Valkey Cache</option>
                <option value="queues">Message Queues</option>
                <option value="schedules">Scheduled Jobs</option>
                <option value="secrets">Secrets Manager</option>
                <option value="app-auth">App Auth (OIDC)</option>
                <option value="containers">Container Apps</option>
              </select>
            </div>
            <CodeBlock
              language="typescript"
              title={`Node.js / TypeScript Integration (${guideService})`}
              code={
                guideService === 'databases'
                  ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/databases', {
  headers: { Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\` },
});
const databases = await res.json();`
                  : guideService === 'storage'
                    ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/storage/buckets', {
  headers: { Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\` },
});
const buckets = await res.json();`
                    : guideService === 'cache'
                      ? `await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/caches/<CACHE_ID>/entries', {
  method: 'PUT',
  headers: {
    Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ key: 'session:123', value: 'active', ttlSeconds: 300 }),
});`
                      : guideService === 'queues'
                        ? `await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/queues/<QUEUE_ID>/jobs', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ name: 'send-welcome-email', payload: { userId: 'u_1' } }),
});`
                        : guideService === 'schedules'
                          ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/schedules', {
  headers: { Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\` },
});`
                          : guideService === 'secrets'
                            ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/secrets/<SECRET_ID>/retrieve', {
  method: 'POST',
  headers: { Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\` },
});
const { value } = await res.json();`
                            : guideService === 'app-auth'
                              ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/app-auth/<INSTANCE_ID>/verify-token', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ token: userAccessToken }),
});`
                              : guideService === 'containers'
                                ? `const res = await fetch('http://127.0.0.1:4000/api/v1/workspaces/${workspaceId}/container-apps', {
  headers: { Authorization: \`Bearer \${process.env.DEVCLOUD_API_KEY}\` },
});`
                                : `import { DeveloperCloudClient } from '@cloud/sdk';

const client = new DeveloperCloudClient({
  baseUrl: 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY!,
  workspaceId: '${workspaceId}',
});

const identity = await client.whoami();
const ops = await client.resources.listOperations({ limit: 10 });`
              }
            />
          </div>

          <CodeBlock
            language="bash"
            title="CLI (devcloud)"
            code={`export DEVCLOUD_API_KEY="dcloud_live_..."
devcloud whoami
devcloud workspace list
devcloud usage --workspace ${workspaceId}`}
          />
        </CardContent>
      </Card>
    </div>
  );
}
