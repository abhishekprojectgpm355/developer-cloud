'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createAuthInstance,
  listAuthInstances,
  type AuthInstanceItem,
} from '@/lib/app-auth-client';
import { getWorkspaceQuotas, statusBadgeVariant, type WorkspaceQuotasResponse } from '@/lib/resource-client';
import {
  getProject,
  listProjects,
  type EnvironmentItem,
  type ProjectSummary,
} from '@/lib/workspace-client';

export default function AppAuthPage() {
  const { activeWorkspace } = useDashboardUser();
  const [instances, setInstances] = React.useState<AuthInstanceItem[]>([]);
  const [quotas, setQuotas] = React.useState<WorkspaceQuotasResponse | null>(null);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [showCreate, setShowCreate] = React.useState(false);
  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const [selectedEnvId, setSelectedEnvId] = React.useState('');
  const [name, setName] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canCreate = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const [instList, quotaRes, projList] = await Promise.all([
        listAuthInstances(activeWorkspace.id),
        getWorkspaceQuotas(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setInstances(instList);
      setQuotas(quotaRes);
      const activeProjs = projList.filter((p) => p.status === 'ACTIVE');
      setProjects(activeProjs);
      setSelectedProjectId((prev) =>
        prev && activeProjs.some((p) => p.id === prev) ? prev : (activeProjs[0]?.id ?? ''),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load authentication instances');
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

  const hasInFlight = instances.some(
    (i) => i.status === 'PROVISIONING' || i.status === 'DELETING',
  );
  React.useEffect(() => {
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadData();
    }, 1500);
    return () => clearInterval(timer);
  }, [hasInFlight, loadData]);

  const authQuota = quotas?.quotas.find((q) => q.resourceType === 'APP_AUTH');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedProjectId || !selectedEnvId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `auth-${Date.now()}`;
      await createAuthInstance(
        activeWorkspace.id,
        {
          projectId: selectedProjectId,
          environmentId: selectedEnvId,
          name: name.trim(),
          slug: slug.trim() || undefined,
        },
        idempotencyKey,
      );
      setName('');
      setSlug('');
      setShowCreate(false);
      setNotice('Authentication instance provisioning queued.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create auth instance');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Authentication</h1>
            <Badge variant="secondary">OIDC / PKCE</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Manage authentication instances, application clients, and user access.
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
              New Auth Instance
            </Button>
          ) : null}
        </div>
      </div>

      {authQuota ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Workspace Auth Instance Quota
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-baseline justify-between">
            <span className="text-2xl font-semibold">
              {authQuota.reserved.count} / {authQuota.limits.maxCount}
            </span>
            <span className="text-xs text-muted-foreground">
              {authQuota.remaining.count} remaining (up to 3 clients & 100 users per instance)
            </span>
          </CardContent>
        </Card>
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
            <CardTitle>Create Application Auth Instance</CardTitle>
            <CardDescription>
              Provisions an isolated authentication instance with an initial PKCE web client.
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
              <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="auth-project">Project</Label>
                  <select
                    id="auth-project"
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
                  <Label htmlFor="auth-env">Environment</Label>
                  <select
                    id="auth-env"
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
                  <Label htmlFor="auth-name">Instance Name</Label>
                  <Input
                    id="auth-name"
                    placeholder="e.g. Storefront Auth"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="auth-slug">Slug (optional)</Label>
                  <Input
                    id="auth-slug"
                    placeholder="auto-generated-from-name"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                </div>

                <div className="flex items-end justify-end gap-2 sm:col-span-2">
                  <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting || !selectedEnvId || !name.trim()}>
                    {submitting ? 'Creating...' : 'Create Auth Instance'}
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
            <ShieldCheck className="h-4 w-4" />
            Auth Instances ({instances.length})
          </CardTitle>
          <CardDescription>
            Application authentication realms in {activeWorkspace?.name ?? 'this workspace'}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading auth instances...</p>
          ) : instances.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <p className="text-sm font-medium">No application auth instances yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Create an authentication instance to manage application clients and users.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {instances.map((inst) => (
                <div
                  key={inst.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/dashboard/auth/${inst.id}`}
                        className="font-medium hover:underline"
                      >
                        {inst.name}
                      </Link>
                      <Badge variant={statusBadgeVariant(inst.status)}>{inst.status}</Badge>
                      <Badge variant="secondary">
                        {inst.isSimulation ? 'Simulation' : 'Authentication'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>Realm: {inst.realmName ?? 'Pending'}</span>
                      {inst.environment ? (
                        <span>
                          {inst.environment.project?.name} / {inst.environment.name}
                        </span>
                      ) : null}
                      <span>
                        Clients: {inst.clients.length}/{inst.maxClients}
                      </span>
                      <span>
                        Users: {inst.observedUserCount}/{inst.maxUsers}
                      </span>
                      {inst.errorMessage ? (
                        <span className="text-destructive">{inst.errorMessage}</span>
                      ) : null}
                    </div>
                  </div>

                  <Link href={`/dashboard/auth/${inst.id}`}>
                    <Button variant="outline" size="sm">
                      Open Instance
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
