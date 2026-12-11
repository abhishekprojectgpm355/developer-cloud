'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Plus, RefreshCw, Zap } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createCache, listCaches, type CacheInstanceItem } from '@/lib/async-services-client';
import { getProject, listProjects, type EnvironmentItem, type ProjectSummary } from '@/lib/workspace-client';

function formatBytes(b: number) {
  if (!b) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CacheListPage() {
  const { activeWorkspace } = useDashboardUser();
  const [items, setItems] = React.useState<CacheInstanceItem[]>([]);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');
  const [name, setName] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canCreate =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const [list, projs] = await Promise.all([
        listCaches(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setItems(list);
      setProjects(projs);
      if (projs[0] && !projectId) setProjectId(projs[0].id);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cache instances');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, projectId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (!activeWorkspace || !projectId) return;
    void getProject(activeWorkspace.id, projectId).then((d) => {
      setEnvironments(d.environments);
      if (d.environments[0]) setEnvironmentId(d.environments[0].id);
    });
  }, [activeWorkspace, projectId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !projectId || !environmentId || !name.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createCache(activeWorkspace.id, { projectId, environmentId, name: name.trim() });
      setName('');
      setNotice('Cache instance provisioning queued.');
      setTimeout(() => void loadAll(), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create cache');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cache as a Service</h1>
          <p className="text-sm text-muted-foreground">
            Tenant-isolated, API-backed ephemeral key-value caches with TTL, LRU eviction, and atomic counters.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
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

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4" />
              Create Cache Instance
            </CardTitle>
            <CardDescription>Default limit: 1,000 keys / 16 MiB logical payload per instance.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. App Cache" required />
              </div>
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
              <div className="flex items-end">
                <Button type="submit" disabled={busy || !name.trim()} className="w-full">
                  {busy ? 'Creating...' : 'Create Cache'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <Card key={item.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Zap className="h-4 w-4 text-primary" />
                  <Link href={`/dashboard/cache/${item.id}`} className="hover:underline">
                    {item.name}
                  </Link>
                </CardTitle>
                <Badge variant={item.status === 'READY' ? 'success' : 'secondary'}>{item.status}</Badge>
              </div>
              <CardDescription>
                {item.environment?.project?.name ?? 'Project'} / {item.environment?.name ?? 'Env'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {item.keyCount} / {item.maxKeys} keys • {formatBytes(item.usedBytes)} / {formatBytes(item.maxMemoryBytes)}
              </span>
              <Link href={`/dashboard/cache/${item.id}`}>
                <Button variant="outline" size="sm" type="button">Open Studio</Button>
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
