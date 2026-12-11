'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getWorkspaceQuotas, statusBadgeVariant, type WorkspaceQuotasResponse } from '@/lib/resource-client';
import {
  createBucket,
  formatBytes,
  listBuckets,
  type StorageBucketItem,
} from '@/lib/storage-client';
import {
  getProject,
  listProjects,
  type EnvironmentItem,
  type ProjectSummary,
} from '@/lib/workspace-client';

export default function ObjectStoragePage() {
  const { activeWorkspace } = useDashboardUser();
  const [buckets, setBuckets] = React.useState<StorageBucketItem[]>([]);
  const [quotas, setQuotas] = React.useState<WorkspaceQuotasResponse | null>(null);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [showCreate, setShowCreate] = React.useState(false);
  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const [selectedEnvId, setSelectedEnvId] = React.useState('');
  const [bucketName, setBucketName] = React.useState('');
  const [bucketSlug, setBucketSlug] = React.useState('');
  const [storageMb, setStorageMb] = React.useState('256');
  const [submitting, setSubmitting] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canCreate = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const [bucketList, quotaRes, projList] = await Promise.all([
        listBuckets(activeWorkspace.id),
        getWorkspaceQuotas(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setBuckets(bucketList);
      setQuotas(quotaRes);
      const activeProjs = projList.filter((p) => p.status === 'ACTIVE');
      setProjects(activeProjs);
      setSelectedProjectId((prev) =>
        prev && activeProjs.some((p) => p.id === prev) ? prev : (activeProjs[0]?.id ?? ''),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load object storage');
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

  const hasInFlight = buckets.some(
    (b) => b.status === 'PROVISIONING' || b.status === 'DELETING',
  );

  React.useEffect(() => {
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadData();
    }, 1500);
    return () => clearInterval(timer);
  }, [hasInFlight, loadData]);

  const storageQuota = quotas?.quotas.find((q) => q.resourceType === 'OBJECT_STORAGE');

  async function handleCreateBucket(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedProjectId || !selectedEnvId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `bucket-${Date.now()}`;

      await createBucket(
        activeWorkspace.id,
        {
          projectId: selectedProjectId,
          environmentId: selectedEnvId,
          name: bucketName.trim(),
          slug: bucketSlug.trim() || undefined,
          storageMb: Math.max(1, Number(storageMb) || 256),
        },
        idempotencyKey,
      );

      setBucketName('');
      setBucketSlug('');
      setShowCreate(false);
      setNotice('Bucket provisioning queued.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bucket');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Object Storage</h1>
            <Badge variant="secondary">S3-Compatible</Badge>
            <Badge variant="secondary">Private Buckets</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Upload, preview, and share files from private buckets.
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
              New Bucket
            </Button>
          ) : null}
        </div>
      </div>

      {storageQuota ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Bucket Count Quota
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold">
                {storageQuota.reserved.count} / {storageQuota.limits.maxCount}
              </span>
              <span className="text-xs text-muted-foreground">
                {storageQuota.remaining.count} remaining
              </span>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Combined Storage Allocation
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold">
                {storageQuota.reserved.storageMb} / {storageQuota.limits.maxStorageMb} MiB
              </span>
              <span className="text-xs text-muted-foreground">
                {storageQuota.remaining.storageMb} MiB available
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
            <CardTitle>Create Object Storage Bucket</CardTitle>
            <CardDescription>
              Provisions a private object storage bucket and reserves capacity from your workspace quota.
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
              <form onSubmit={handleCreateBucket} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bucket-project">Project</Label>
                  <select
                    id="bucket-project"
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
                  <Label htmlFor="bucket-env">Environment</Label>
                  <select
                    id="bucket-env"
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
                  <Label htmlFor="bucket-name">Bucket Name</Label>
                  <Input
                    id="bucket-name"
                    placeholder="e.g. App Assets"
                    value={bucketName}
                    onChange={(e) => setBucketName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bucket-slug">Slug (optional)</Label>
                  <Input
                    id="bucket-slug"
                    placeholder="auto-generated-from-name"
                    value={bucketSlug}
                    onChange={(e) => setBucketSlug(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bucket-capacity">Reserved Capacity (MiB)</Label>
                  <Input
                    id="bucket-capacity"
                    type="number"
                    min={1}
                    max={storageQuota?.remaining.storageMb ?? 1024}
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
                    disabled={submitting || !selectedEnvId || !bucketName.trim()}
                  >
                    {submitting ? 'Creating...' : 'Create Bucket'}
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
            <HardDrive className="h-4 w-4" />
            Storage Buckets ({buckets.length})
          </CardTitle>
          <CardDescription>
            Buckets in {activeWorkspace?.name ?? 'this workspace'}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading buckets...</p>
          ) : buckets.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <p className="text-sm font-medium">No storage buckets yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Create an object storage bucket to store and manage files.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {buckets.map((bucket) => (
                <div
                  key={bucket.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/dashboard/storage/${bucket.id}`}
                        className="font-medium hover:underline"
                      >
                        {bucket.name}
                      </Link>
                      <Badge variant={statusBadgeVariant(bucket.status)}>{bucket.status}</Badge>
                      <Badge variant="default">
                        {bucket.isSimulation ? 'Simulation' : 'Object Storage'}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Lock className="h-3 w-3" />
                        {bucket.accessMode}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>Slug: {bucket.slug}</span>
                      {bucket.environment ? (
                        <span>
                          {bucket.environment.project?.name} / {bucket.environment.name}
                        </span>
                      ) : null}
                      <span>
                        Used: {formatBytes(bucket.usedBytes)} / {formatBytes(bucket.allocatedBytes)}
                      </span>
                      <span>Objects: {bucket.objectCount}</span>
                      {bucket.errorMessage ? (
                        <span className="text-destructive">{bucket.errorMessage}</span>
                      ) : null}
                    </div>
                  </div>

                  <Link href={`/dashboard/storage/${bucket.id}`}>
                    <Button variant="outline" size="sm">
                      Open Bucket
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
