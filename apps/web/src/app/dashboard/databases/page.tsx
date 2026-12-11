'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  ExternalLink,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createDatabase,
  listDatabases,
  type DatabaseItem,
} from '@/lib/database-client';
import { getWorkspaceQuotas, statusBadgeVariant, type WorkspaceQuotasResponse } from '@/lib/resource-client';
import { formatBytes } from '@/lib/storage-client';
import {
  getProject,
  listProjects,
  type EnvironmentItem,
  type ProjectSummary,
} from '@/lib/workspace-client';

export default function DatabasesPage() {
  const { activeWorkspace } = useDashboardUser();
  const [databases, setDatabases] = React.useState<DatabaseItem[]>([]);
  const [quotas, setQuotas] = React.useState<WorkspaceQuotasResponse | null>(null);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [showCreate, setShowCreate] = React.useState(false);
  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const [selectedEnvId, setSelectedEnvId] = React.useState('');
  const [dbName, setDbName] = React.useState('');
  const [dbSlug, setDbSlug] = React.useState('');
  const [storageMb, setStorageMb] = React.useState('256');
  const [submitting, setSubmitting] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canCreate = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const [dbList, quotaRes, projList] = await Promise.all([
        listDatabases(activeWorkspace.id),
        getWorkspaceQuotas(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setDatabases(dbList);
      setQuotas(quotaRes);
      const activeProjs = projList.filter((p) => p.status === 'ACTIVE');
      setProjects(activeProjs);
      setSelectedProjectId((prev) =>
        prev && activeProjs.some((p) => p.id === prev) ? prev : (activeProjs[0]?.id ?? ''),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load databases');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  React.useEffect(() => {
    setLoading(true);
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    if (!activeWorkspace || !selectedProjectId) {
      setEnvironments([]);
      setSelectedEnvId('');
      return;
    }
    let cancelled = false;
    getProject(activeWorkspace.id, selectedProjectId)
      .then((detail) => {
        if (cancelled) return;
        const activeEnvs = detail.environments.filter((e) => e.status === 'ACTIVE');
        setEnvironments(activeEnvs);
        setSelectedEnvId((prev) =>
          prev && activeEnvs.some((e) => e.id === prev) ? prev : (activeEnvs[0]?.id ?? ''),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setEnvironments([]);
          setSelectedEnvId('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, selectedProjectId]);

  const hasInFlight = databases.some(
    (d) => d.status === 'PROVISIONING' || d.status === 'DELETING',
  );
  React.useEffect(() => {
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadData();
    }, 1500);
    return () => clearInterval(timer);
  }, [hasInFlight, loadData]);

  const pgQuota = quotas?.quotas.find((q) => q.resourceType === 'POSTGRESQL');

  async function handleCreateDatabase(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedProjectId || !selectedEnvId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `pg-${Date.now()}`;

      await createDatabase(
        activeWorkspace.id,
        {
          projectId: selectedProjectId,
          environmentId: selectedEnvId,
          name: dbName.trim(),
          slug: dbSlug.trim() || undefined,
          storageMb: Math.max(64, Number(storageMb) || 256),
        },
        idempotencyKey,
      );

      setDbName('');
      setDbSlug('');
      setShowCreate(false);
      setNotice('PostgreSQL database provisioning queued on local customer cluster.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create database');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Databases</h1>
            <Badge variant="default">PostgreSQL 17</Badge>
            <Badge variant="secondary">Local-only</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Provision logically isolated PostgreSQL databases on the dedicated customer cluster.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {canCreate ? (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New Database
            </Button>
          ) : null}
        </div>
      </div>

      {pgQuota ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Database Count Quota
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold">
                {pgQuota.reserved.count} / {pgQuota.limits.maxCount}
              </span>
              <span className="text-xs text-muted-foreground">
                {pgQuota.remaining.count} remaining
              </span>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Reserved Database Allocation
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold">
                {pgQuota.reserved.storageMb} / {pgQuota.limits.maxStorageMb} MiB
              </span>
              <span className="text-xs text-muted-foreground">
                {pgQuota.remaining.storageMb} MiB available
              </span>
            </CardContent>
          </Card>
        </div>
      ) : null}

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

      {showCreate && canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Create PostgreSQL Database</CardTitle>
            <CardDescription>
              Provisions an isolated database and non-privileged role on port 5433 (local-only).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {projects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Create an active project first under{' '}
                <Link href="/dashboard/projects" className="underline">
                  Projects
                </Link>
                .
              </p>
            ) : (
              <form onSubmit={handleCreateDatabase} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="db-project">Project</Label>
                  <select
                    id="db-project"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    required
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="db-env">Environment</Label>
                  <select
                    id="db-env"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={selectedEnvId}
                    onChange={(e) => setSelectedEnvId(e.target.value)}
                    required
                  >
                    {environments.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.name} ({env.slug})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="db-name">Database Name</Label>
                  <Input
                    id="db-name"
                    placeholder="e.g. Orders DB"
                    value={dbName}
                    onChange={(e) => setDbName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="db-slug">Slug (optional)</Label>
                  <Input
                    id="db-slug"
                    placeholder="auto-generated-from-name"
                    value={dbSlug}
                    onChange={(e) => setDbSlug(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="db-capacity">Reserved Allocation (MiB)</Label>
                  <Input
                    id="db-capacity"
                    type="number"
                    min={64}
                    max={pgQuota?.remaining.storageMb ?? 512}
                    value={storageMb}
                    onChange={(e) => setStorageMb(e.target.value)}
                    required
                  />
                </div>

                <div className="flex items-end justify-end gap-2 sm:col-span-2">
                  <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting || !selectedEnvId || !dbName.trim()}
                  >
                    {submitting ? 'Creating...' : 'Create Database'}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4" />
            Workspace Databases ({databases.length})
          </CardTitle>
          <CardDescription>
            PostgreSQL databases in {activeWorkspace?.name ?? 'this workspace'}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading databases...</p>
          ) : databases.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <p className="text-sm font-medium">No PostgreSQL databases yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Provision a PostgreSQL 17 database to obtain connection credentials and manage backups.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {databases.map((db) => (
                <div
                  key={db.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/dashboard/databases/${db.id}`}
                        className="font-medium hover:underline"
                      >
                        {db.name}
                      </Link>
                      <Badge variant={statusBadgeVariant(db.status)}>{db.status}</Badge>
                      <Badge variant="default">
                        {db.isSimulation ? 'Simulation' : 'PostgreSQL 17'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>Slug: {db.slug}</span>
                      {db.environment ? (
                        <span>
                          {db.environment.project?.name} / {db.environment.name}
                        </span>
                      ) : null}
                      <span>
                        Observed: {formatBytes(db.observedSizeBytes)} / Reserved:{' '}
                        {formatBytes(db.allocatedBytes)}
                      </span>
                      <span>
                        Connections: {db.activeConnections}/{db.connectionLimit}
                      </span>
                      {db.errorMessage ? (
                        <span className="text-destructive">{db.errorMessage}</span>
                      ) : null}
                    </div>
                  </div>

                  <Link href={`/dashboard/databases/${db.id}`}>
                    <Button variant="outline" size="sm">
                      Open Database
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
