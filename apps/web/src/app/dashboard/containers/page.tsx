'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { TrustedBuildsPanel } from '@/components/dashboard/trusted-builds-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createContainerApp,
  listApprovedImages,
  listContainerApps,
  type ApprovedContainerImageItem,
  type ContainerAppItem,
} from '@/lib/container-hosting-client';
import {
  getWorkspaceQuotas,
  statusBadgeVariant,
  type WorkspaceQuotasResponse,
} from '@/lib/resource-client';
import {
  getProject,
  listProjects,
  type EnvironmentItem,
  type ProjectSummary,
} from '@/lib/workspace-client';

function sanitizeSubdomainPreview(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export default function ContainerHostingPage() {
  const { activeWorkspace } = useDashboardUser();
  const [apps, setApps] = React.useState<ContainerAppItem[]>([]);
  const [images, setImages] = React.useState<ApprovedContainerImageItem[]>([]);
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
  const [subdomain, setSubdomain] = React.useState('');
  const [approvedImageKey, setApprovedImageKey] = React.useState('whoami-http');
  const [workloadType, setWorkloadType] = React.useState<'WEB_SERVICE' | 'BACKGROUND_WORKER'>('WEB_SERVICE');
  const [containerPort, setContainerPort] = React.useState('8080');
  const [healthCheckPath, setHealthCheckPath] = React.useState('/health');
  const [submitting, setSubmitting] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canCreate = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [appList, imageList, quotaRes, projectList] = await Promise.all([
        listContainerApps(activeWorkspace.id),
        listApprovedImages(activeWorkspace.id),
        getWorkspaceQuotas(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setApps(appList);
      setImages(imageList);
      setQuotas(quotaRes);
      setProjects(projectList);
      if (!selectedProjectId && projectList.length > 0) {
        setSelectedProjectId(projectList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load container applications');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, selectedProjectId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    if (!activeWorkspace || !selectedProjectId) {
      setEnvironments([]);
      return;
    }
    let cancelled = false;
    getProject(activeWorkspace.id, selectedProjectId)
      .then((proj) => {
        if (cancelled) return;
        setEnvironments(proj.environments ?? []);
        if (proj.environments?.length) {
          setSelectedEnvId(proj.environments[0].id);
        } else {
          setSelectedEnvId('');
        }
      })
      .catch(() => {
        if (!cancelled) setEnvironments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, selectedProjectId]);

  React.useEffect(() => {
    const hasPending = apps.some((a) => a.status === 'PROVISIONING' || a.status === 'DELETING');
    if (!hasPending) return;
    const timer = setInterval(() => {
      void loadData();
    }, 2500);
    return () => clearInterval(timer);
  }, [apps, loadData]);

  function handleSelectImage(key: string) {
    setApprovedImageKey(key);
    const img = images.find((i) => i.key === key);
    if (img) {
      setContainerPort(String(img.defaultPort));
      setHealthCheckPath(img.healthCheckPath);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedProjectId || !selectedEnvId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await createContainerApp(activeWorkspace.id, {
        projectId: selectedProjectId,
        environmentId: selectedEnvId,
        name: name.trim(),
        subdomain: subdomain.trim() || undefined,
        workloadType,
        approvedImageKey,
        containerPort: Number(containerPort) || 8080,
        healthCheckPath: healthCheckPath.trim() || '/',
      });
      const label = name.trim();
      setShowCreate(false);
      setName('');
      setSubdomain('');
      setNotice(`Provisioning container application "${label}"...`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create container application');
    } finally {
      setSubmitting(false);
    }
  }

  const containerQuota = quotas?.quotas.find((q) => q.resourceType === 'CONTAINER_APP');
  const previewSubdomain = sanitizeSubdomainPreview(subdomain || name);
  const selectedImage = images.find((i) => i.key === approvedImageKey);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Container Application Hosting</h1>
          <p className="text-sm text-muted-foreground">
            Deploy approved, digest-pinned OCI images into isolated containers on managed subdomains.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {canCreate ? (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="mr-2 h-4 w-4" />
              New Container App
            </Button>
          ) : null}
        </div>
      </div>

      {containerQuota ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Container Apps Quota</CardDescription>
              <CardTitle className="text-xl">
                {containerQuota.reserved.count} / {containerQuota.limits.maxCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Reserved: {containerQuota.reserved.memoryMb} MiB / {containerQuota.limits.maxMemoryMb} MiB RAM,{' '}
              {(containerQuota.limits.maxCpuMillicores / 1000).toFixed(2)} vCPU max.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Local DNS & App Domain</CardDescription>
              <CardTitle className="text-xl font-mono">*.apps.devcloud.test</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Local DNS resolves wildcard app subdomains on <span className="font-mono">127.0.0.1:15353</span>.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Application Access</CardDescription>
              <CardTitle className="text-xl font-mono">HTTP :8090 / HTTPS :8444</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Local trusted-image dev runtime (runc, read-only rootfs, non-root, cap-drop ALL). Production NO-GO.
            </CardContent>
          </Card>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {showCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Deploy Approved Container Application</CardTitle>
            <CardDescription>
              Select an allowlisted, digest-pinned OCI image. Containers run non-root with 256 MiB RAM and 0.25 vCPU limits.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="app-project">Project</Label>
                <select
                  id="app-project"
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  required
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="app-env">Environment</Label>
                <select
                  id="app-env"
                  value={selectedEnvId}
                  onChange={(e) => setSelectedEnvId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  required
                >
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="app-name">Application Name</Label>
                <Input
                  id="app-name"
                  placeholder="Student API"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="app-subdomain">Subdomain (optional)</Label>
                <Input
                  id="app-subdomain"
                  placeholder="student-api"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Preview:{' '}
                  <span className="font-mono text-foreground">
                    {previewSubdomain
                      ? `${previewSubdomain}.apps.devcloud.test`
                      : '<subdomain>.apps.devcloud.test'}
                  </span>
                </p>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="app-workload-type">Workload Type</Label>
                <select
                  id="app-workload-type"
                  value={workloadType}
                  onChange={(e) => setWorkloadType(e.target.value as 'WEB_SERVICE' | 'BACKGROUND_WORKER')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="WEB_SERVICE">Web Service (Public HTTP Ingress)</option>
                  <option value="BACKGROUND_WORKER">Background Worker (Private Internal Runtime)</option>
                </select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="app-image">Approved OCI Image</Label>
                <select
                  id="app-image"
                  value={approvedImageKey}
                  onChange={(e) => handleSelectImage(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  {images.map((img) => (
                    <option key={img.key} value={img.key}>
                      {img.name} ({img.version} — {img.license})
                    </option>
                  ))}
                </select>
                {selectedImage ? (
                  <p className="font-mono text-xs text-muted-foreground break-all">
                    {selectedImage.reference}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="app-port">Container Port</Label>
                <Input
                  id="app-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={containerPort}
                  onChange={(e) => setContainerPort(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="app-health">Health Check Path</Label>
                <Input
                  id="app-health"
                  value={healthCheckPath}
                  onChange={(e) => setHealthCheckPath(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-2 md:col-span-2">
                <Button type="submit" disabled={submitting || !selectedEnvId || !name.trim()}>
                  {submitting ? 'Provisioning...' : 'Deploy Container App'}
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading && apps.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading container applications...
          </CardContent>
        </Card>
      ) : apps.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <Box className="h-10 w-10 text-muted-foreground" />
            <div>
              <p className="font-medium">No container applications yet</p>
              <p className="text-sm text-muted-foreground">
                Deploy an approved OCI image to get an isolated container, managed URL, live logs, and metrics.
              </p>
            </div>
            {canCreate ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Container App
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {apps.map((app) => (
            <Card key={app.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Box className="h-4 w-4 text-muted-foreground" />
                      {app.name}
                    </CardTitle>
                    <CardDescription className="mt-1 font-mono text-xs">
                      {app.defaultHostname}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {app.isSimulation ? <Badge variant="warning">Simulation</Badge> : null}
                    <Badge variant={statusBadgeVariant(app.status)}>{app.status}</Badge>
                    {!app.isSimulation ? (
                      <Badge
                        variant={
                          app.runtimeState === 'RUNNING'
                            ? 'success'
                            : app.runtimeState === 'FAILED'
                              ? 'warning'
                              : 'secondary'
                        }
                      >
                        {app.runtimeState}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                  <div>
                    <span className="block font-medium text-foreground">Environment</span>
                    {app.environment?.project?.name ?? 'Project'} / {app.environment?.name ?? 'Env'}
                  </div>
                  <div>
                    <span className="block font-medium text-foreground">Image</span>
                    {app.approvedImageKey}
                  </div>
                  <div>
                    <span className="block font-medium text-foreground">Health</span>
                    {app.healthStatus} ({app.healthCheckPath})
                  </div>
                  <div>
                    <span className="block font-medium text-foreground">Limits</span>
                    {app.limits.memoryMb} MiB / {(app.limits.cpuMillicores / 1000).toFixed(2)} vCPU
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex items-center gap-2">
                    {app.hostingEndpoints.httpUrl && !app.isSimulation ? (
                      <a
                        href={app.hostingEndpoints.httpUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        HTTP :{app.hostingEndpoints.httpPort}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                  <Link href={`/dashboard/containers/${app.id}`}>
                    <Button size="sm" variant="outline">
                      Manage App
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {activeWorkspace && (
        <TrustedBuildsPanel
          workspaceId={activeWorkspace.id}
          projectId={selectedProjectId}
          environmentId={selectedEnvId}
          apps={apps.map((a) => ({ id: a.id, name: a.name }))}
        />
      )}
    </div>
  );
}
