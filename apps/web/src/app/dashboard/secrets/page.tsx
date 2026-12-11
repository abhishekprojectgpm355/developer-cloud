'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Lock, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createSecret, listSecrets, type SecretSummaryItem } from '@/lib/secrets-client';
import { getProject, listProjects, type EnvironmentItem, type ProjectSummary } from '@/lib/workspace-client';
import { formatStatusLabel } from '@/lib/format-labels';

function formatEncryptionMode(backend: string): string {
  if (backend === 'AES_256_GCM_ENV_KEY') {
    return 'AES-256-GCM';
  }
  return formatStatusLabel(backend);
}

export default function SecretsManagerPage() {
  const { activeWorkspace } = useDashboardUser();
  const [secrets, setSecrets] = React.useState<SecretSummaryItem[]>([]);
  const [backend, setBackend] = React.useState('AES_256_GCM_ENV_KEY');
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');

  const [name, setName] = React.useState('');
  const [value, setValue] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [rotationDays, setRotationDays] = React.useState('90');

  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canWrite =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const [res, projs] = await Promise.all([
        listSecrets(activeWorkspace.id, projectId || undefined, environmentId || undefined),
        listProjects(activeWorkspace.id),
      ]);
      setSecrets(res.items);
      setBackend(res.backend);
      setProjects(projs);
      if (projs[0] && !projectId) setProjectId(projs[0].id);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load secrets');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, projectId, environmentId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (!activeWorkspace || !projectId) return;
    void getProject(activeWorkspace.id, projectId).then((d) => {
      setEnvironments(d.environments);
      if (d.environments[0] && !d.environments.some((e) => e.id === environmentId)) {
        setEnvironmentId(d.environments[0].id);
      }
    });
  }, [activeWorkspace, projectId, environmentId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !projectId || !environmentId || !name.trim() || !value) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createSecret(activeWorkspace.id, {
        projectId,
        environmentId,
        name: name.trim(),
        value,
        description: description.trim() || undefined,
        rotationIntervalDays: rotationDays ? Number(rotationDays) : undefined,
      });
      setName('');
      setValue('');
      setDescription('');
      setNotice('Secret encrypted and stored (AES-256-GCM).');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create secret');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Secrets Manager</h1>
          <p className="text-sm text-muted-foreground">
            Environment-scoped secrets encrypted with {formatEncryptionMode(backend)} and tenant/environment/version binding. Values are never returned in list responses.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Encryption</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              {formatEncryptionMode(backend)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Authenticated encryption (unique 96-bit nonces)
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Secrets in Scope</CardDescription>
            <CardTitle className="text-2xl">{secrets.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Max 100 secrets per workspace
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Rotation Due</CardDescription>
            <CardTitle className="text-2xl">{secrets.filter((s) => s.rotationDue).length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Manual replacement + binding redeploy
          </CardContent>
        </Card>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Environment Scope</CardTitle>
          <CardDescription>Secrets are strictly isolated per project environment.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Project</Label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Environment</Label>
            <select
              value={environmentId}
              onChange={(e) => setEnvironmentId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {environments.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.name}</option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4" />
              Create Secret
            </CardTitle>
            <CardDescription>Write-only input; value is encrypted before persistence and never stored in browser storage.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">Secret Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="STRIPE_WEBHOOK_SECRET" className="font-mono" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Secret Value</Label>
                <Input type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder="••••••••••••" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Rotation Reminder (days)</Label>
                <Input type="number" value={rotationDays} onChange={(e) => setRotationDays(e.target.value)} placeholder="90" />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={busy || !name.trim() || !value} className="w-full">
                  {busy ? 'Encrypting...' : 'Store Secret'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Secret Metadata List</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {secrets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No secrets in this environment.</p>
          ) : (
            secrets.map((sec) => (
              <div key={sec.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Lock className="h-3.5 w-3.5 text-primary" />
                    <Link href={`/dashboard/secrets/${sec.id}`} className="font-mono font-semibold hover:underline">
                      {sec.name}
                    </Link>
                    <Badge variant={sec.status === 'ACTIVE' ? 'success' : 'warning'}>{sec.status}</Badge>
                    <Badge variant="secondary">v{sec.currentVersion}</Badge>
                    {sec.rotationDue ? <Badge variant="warning">Rotation Due</Badge> : null}
                  </div>
                  <div className="text-muted-foreground">
                    Value: <span className="font-mono">{sec.maskedPreview}</span> • {sec.environment?.name ?? 'Env'} • Bindings: {sec.bindingCount}
                  </div>
                </div>
                <Link href={`/dashboard/secrets/${sec.id}`}>
                  <Button variant="outline" size="sm" type="button">Inspect</Button>
                </Link>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
