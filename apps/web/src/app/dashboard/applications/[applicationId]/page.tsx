'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  AppWindow,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Database,
  Download,
  ExternalLink,
  FolderKanban,
  Globe,
  HardDrive,
  RefreshCw,
  Rocket,
  RotateCcw,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  archiveApplication,
  cleanupApplicationResources,
  deployApplicationStaticFrontend,
  getApplicationDetail,
  getApplicationStarterUrl,
  retryApplicationProvisioning,
  type ApplicationItem,
  type ApplicationResourceBindingItem,
} from '@/lib/applications-client';
import {
  listWorkspaceDeployments,
  type UnifiedDeploymentItem,
} from '@/lib/deployments-client';

type DetailTab = 'overview' | 'resources' | 'deployments' | 'config' | 'activity' | 'settings';

function statusBadgeVariant(status: string): 'default' | 'secondary' | 'success' | 'warning' {
  switch (status) {
    case 'READY':
    case 'SUCCEEDED':
      return 'success';
    case 'FAILED':
    case 'PARTIAL_FAILURE':
      return 'warning';
    case 'ARCHIVED':
      return 'secondary';
    default:
      return 'default';
  }
}

function resourceDeepLink(binding: ApplicationResourceBindingItem): string | null {
  const res = binding.resource;
  if (!res) return null;
  if (res.database?.id) return `/dashboard/databases/${res.database.id}`;
  if (res.storage?.id) return `/dashboard/storage/${res.storage.id}`;
  if (res.auth?.id) return `/dashboard/auth/${res.auth.id}`;
  if (res.staticSite?.id) return `/dashboard/static-hosting/${res.staticSite.id}`;
  if (res.containerApp?.id) return `/dashboard/containers/${res.containerApp.id}`;
  return null;
}

function buildSafeEnvPreview(app: ApplicationItem): string {
  const lines = [
    `# Non-secret integration configuration for ${app.name} (${app.slug})`,
    `APP_NAME="${app.name}"`,
    `APP_SLUG="${app.slug}"`,
    `APP_TEMPLATE="${app.templateVersion.templateSlug}@${app.templateVersion.version}"`,
  ];

  for (const b of app.bindings) {
    const r = b.resource;
    if (!r) continue;
    if (r.database) {
      lines.push(
        `PGHOST="${r.database.host}"`,
        `PGPORT="${r.database.port}"`,
        `PGDATABASE="${r.database.physicalDatabase ?? ''}"`,
        `PGUSER="${r.database.loginRole ?? ''}"`,
        `PGPASSWORD="<retrieve-from-database-connection-settings>"`,
      );
    }
    if (r.storage) {
      lines.push(
        `STORAGE_BUCKET_ID="${r.storage.id}"`,
        `STORAGE_BUCKET_NAME="${r.storage.physicalBucket}"`,
        `STORAGE_API_BASE="/api/v1/workspaces/${app.workspaceId}/storage/buckets/${r.storage.id}"`,
      );
    }
    if (r.auth) {
      lines.push(
        `OIDC_REALM="${r.auth.realmName}"`,
        `OIDC_ISSUER_URL="${r.auth.issuerUrl}"`,
        `OIDC_CLIENT_ID="${r.auth.clients[0]?.clientId ?? '<configure-oidc-client>'}"`,
      );
    }
    if (r.staticSite?.primaryUrl) {
      lines.push(`FRONTEND_URL="${r.staticSite.primaryUrl}"`);
    }
    if (r.containerApp?.primaryUrl) {
      lines.push(`BACKEND_URL="${r.containerApp.primaryUrl}"`);
    }
  }
  return lines.join('\n');
}

export default function ApplicationDetailPage() {
  const params = useParams<{ applicationId: string }>();
  const router = useRouter();
  const { activeWorkspace } = useDashboardUser();
  const applicationId = params?.applicationId ?? '';

  const [app, setApp] = React.useState<ApplicationItem | null>(null);
  const [deployments, setDeployments] = React.useState<UnifiedDeploymentItem[]>([]);
  const [activeTab, setActiveTab] = React.useState<DetailTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmCleanupName, setConfirmCleanupName] = React.useState('');

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const canAdmin =
    activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadDetail = React.useCallback(async () => {
    if (!activeWorkspace || !applicationId) return;
    setLoading(true);
    try {
      const [detail, depRes] = await Promise.all([
        getApplicationDetail(activeWorkspace.id, applicationId),
        listWorkspaceDeployments(activeWorkspace.id, { applicationId, limit: 15 }).catch(() => ({
          items: [],
          pagination: { page: 1, limit: 15, total: 0, totalPages: 1 },
        })),
      ]);
      setApp(detail);
      setDeployments(depRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load application details');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, applicationId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleRetry() {
    if (!activeWorkspace || !app) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await retryApplicationProvisioning(activeWorkspace.id, app.id);
      setApp(updated);
      setNotice('Provisioning retry completed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeployStatic() {
    if (!activeWorkspace || !app) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await deployApplicationStaticFrontend(activeWorkspace.id, app.id);
      const url = typeof result.url === 'string' ? result.url : null;
      setNotice(
        url
          ? `Static frontend deployed and live at ${url}`
          : 'Static frontend deployment completed.',
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Static frontend deployment failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive() {
    if (!activeWorkspace || !app) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await archiveApplication(activeWorkspace.id, app.id);
      setApp(updated);
      setNotice('Application archived. Connected resources were preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive application');
    } finally {
      setBusy(false);
    }
  }

  async function handleCleanup() {
    if (!activeWorkspace || !app) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await cleanupApplicationResources(
        activeWorkspace.id,
        app.id,
        confirmCleanupName.trim(),
      );
      setNotice(
        `Cleanup complete: ${result.deletedResourceIds.length} created resource(s) deleted, ${result.preservedExistingIds.length} attached resource(s) preserved.`,
      );
      router.push('/dashboard/applications');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setBusy(false);
    }
  }

  const staticBinding = app?.bindings.find((b) => b.resource?.staticSite) ?? null;
  const latestRun = app?.runs?.[0] ?? null;

  const tabs: Array<{ id: DetailTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: AppWindow },
    { id: 'resources', label: `Resources (${app?.bindings.length ?? 0})`, icon: FolderKanban },
    { id: 'deployments', label: `Deployments (${deployments.length})`, icon: Rocket },
    { id: 'config', label: 'Integration', icon: Code2 },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/dashboard/applications"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Applications
          </Link>
          {app ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">{app.name}</h1>
              <Badge variant={statusBadgeVariant(app.status)}>{app.status}</Badge>
              <Badge variant="secondary">
                {app.definition?.name ?? app.templateVersion.templateSlug} v{app.templateVersion.version}
              </Badge>
            </div>
          ) : (
            <h1 className="text-2xl font-semibold tracking-tight">Application Details</h1>
          )}
          {app ? (
            <p className="text-sm text-muted-foreground">
              Slug: <span className="font-mono">{app.slug}</span> • Stack: {app.definition?.stack ?? 'Custom'}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDetail()} disabled={loading || busy}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {activeWorkspace && app ? (
            <a href={getApplicationStarterUrl(activeWorkspace.id, app.id)} download>
              <Button size="sm" type="button">
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Download Starter ZIP
              </Button>
            </a>
          ) : null}
        </div>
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

      {loading && !app ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading application orchestration state...
          </CardContent>
        </Card>
      ) : !app ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Application not found in this workspace.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <Button
                  key={tab.id}
                  variant={isActive ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon className="mr-1.5 h-3.5 w-3.5" />
                  {tab.label}
                </Button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Orchestration Status</CardDescription>
                    <CardTitle className="text-lg">{app.status}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Updated {new Date(app.updatedAt).toLocaleString()}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Connected Resources</CardDescription>
                    <CardTitle className="text-lg">{app.bindings.length}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {app.bindings.filter((b) => b.createdByApp).length} created •{' '}
                    {app.bindings.filter((b) => !b.createdByApp).length} attached
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Backend Hosting Mode</CardDescription>
                    <CardTitle className="text-lg">
                      {app.definition?.backendHostingMode ?? 'NONE'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {app.definition?.frontendDeploySupported
                      ? 'Trusted static deploy enabled'
                      : 'Starter project download'}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Live Frontend</CardDescription>
                    <CardTitle className="truncate text-lg">
                      {staticBinding?.resource?.staticSite?.primaryUrl ? 'Active' : 'Not Deployed'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {staticBinding?.resource?.staticSite?.primaryUrl ? (
                      <a
                        href={staticBinding.resource.staticSite.primaryUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        Open Site <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      'Deploy from card below'
                    )}
                  </CardContent>
                </Card>
              </div>

              {app.definition?.frontendDeploySupported && staticBinding?.resource?.staticSite ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Rocket className="h-4 w-4" />
                      Trusted Static Frontend Deployment
                    </CardTitle>
                    <CardDescription>
                      Publish the starter page to{' '}
                      <span className="font-mono">{staticBinding.resource.staticSite.subdomain}</span>.
                      To publish your own application, upload its built ZIP in Static Hosting.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 text-sm">
                      <div>
                        Site URL:{' '}
                        {staticBinding.resource.staticSite.primaryUrl ? (
                          <a
                            href={staticBinding.resource.staticSite.primaryUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-primary hover:underline"
                          >
                            {staticBinding.resource.staticSite.primaryUrl}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">Publish a deployment to get a live URL.</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Active Deployment:{' '}
                        <span className="font-mono">
                          {staticBinding.resource.staticSite.activeDeploymentId ?? 'None yet'}
                        </span>
                      </div>
                    </div>
                    {canManage && app.status !== 'ARCHIVED' ? (
                      <Button onClick={() => void handleDeployStatic()} disabled={busy}>
                        <Rocket className="mr-1.5 h-4 w-4" />
                        {busy ? 'Deploying...' : 'Deploy Starter Frontend'}
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-base">Provisioning Progress</CardTitle>
                    <CardDescription>
                      {latestRun
                        ? `Latest run (${latestRun.status}) started ${new Date(latestRun.startedAt).toLocaleString()}`
                        : 'No provisioning runs recorded yet.'}
                    </CardDescription>
                  </div>
                  {canManage && (app.status === 'PARTIAL_FAILURE' || app.status === 'FAILED') ? (
                    <Button variant="outline" size="sm" onClick={() => void handleRetry()} disabled={busy}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Retry Failed Steps
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3">
                  {latestRun?.steps?.length ? (
                    latestRun.steps.map((step) => (
                      <div
                        key={step.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <span>
                              {step.stepOrder}. {step.stepKey}
                            </span>
                            {step.resourceType ? (
                              <Badge variant="secondary">{step.resourceType}</Badge>
                            ) : null}
                          </div>
                          {step.errorMessage ? (
                            <p className="text-xs text-destructive">{step.errorMessage}</p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            Attempts: {step.attemptCount}
                          </span>
                          <Badge variant={statusBadgeVariant(step.status)}>{step.status}</Badge>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">No step telemetry recorded.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'resources' && (
            <div className="grid gap-4 md:grid-cols-2">
              {app.bindings.map((binding) => {
                const res = binding.resource;
                const link = resourceDeepLink(binding);
                return (
                  <Card key={binding.id}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="flex items-center gap-2 text-base">
                            {binding.resourceType === 'POSTGRES' && <Database className="h-4 w-4" />}
                            {binding.resourceType === 'STORAGE_BUCKET' && <HardDrive className="h-4 w-4" />}
                            {binding.resourceType === 'AUTH_INSTANCE' && <ShieldCheck className="h-4 w-4" />}
                            {binding.resourceType === 'STATIC_SITE' && <Globe className="h-4 w-4" />}
                            {res?.name ?? binding.slotKey}
                          </CardTitle>
                          <CardDescription>
                            Slot: <span className="font-mono">{binding.slotKey}</span> • Mode:{' '}
                            {binding.bindingMode}
                          </CardDescription>
                        </div>
                        <Badge variant={statusBadgeVariant(binding.status)}>{binding.status}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                      <div className="flex flex-wrap gap-2">
                        <Badge variant="secondary">{binding.resourceType}</Badge>
                        <Badge variant="default">
                          {binding.createdByApp ? 'Created by App' : 'Attached Existing'}
                        </Badge>
                      </div>
                      {binding.lastError ? (
                        <p className="text-destructive">{binding.lastError}</p>
                      ) : null}
                      {res?.database ? (
                        <div className="rounded bg-muted p-2 font-mono">
                          {res.database.host}:{res.database.port} / {res.database.physicalDatabase} (role:{' '}
                          {res.database.loginRole})
                        </div>
                      ) : null}
                      {res?.storage ? (
                        <div className="rounded bg-muted p-2 font-mono">
                          Bucket: {res.storage.physicalBucket}
                        </div>
                      ) : null}
                      {res?.auth ? (
                        <div className="rounded bg-muted p-2 font-mono">
                          Realm: {res.auth.realmName} • Clients: {res.auth.clients.length}
                        </div>
                      ) : null}
                      {res?.staticSite?.primaryUrl ? (
                        <div className="rounded bg-muted p-2 font-mono">
                          URL: {res.staticSite.primaryUrl}
                        </div>
                      ) : null}
                      {link ? (
                        <Link href={link}>
                          <Button variant="outline" size="sm" type="button">
                            Open Resource Studio
                          </Button>
                        </Link>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {activeTab === 'deployments' && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base">Connected Resource Deployments</CardTitle>
                  <CardDescription>
                    Deployments across static sites and container apps bound to this application. Provisioning status remains separate from runtime deployment status.
                  </CardDescription>
                </div>
                <Link href="/dashboard/deployments">
                  <Button variant="outline" size="sm" type="button">
                    Open Deployment Center
                  </Button>
                </Link>
              </CardHeader>
              <CardContent className="space-y-3">
                {deployments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No deployments recorded for bound hosting resources yet.
                  </p>
                ) : (
                  deployments.map((dep) => (
                    <div
                      key={dep.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{dep.resourceName}</span>
                          <Badge variant="secondary">v{dep.versionNumber}</Badge>
                          <Badge variant={statusBadgeVariant(dep.status)}>{dep.status}</Badge>
                          {dep.isActive ? <Badge variant="success">Active</Badge> : null}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {dep.deploymentType} • {new Date(dep.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <Link
                        href={
                          dep.deploymentType === 'STATIC_SITE'
                            ? `/dashboard/static-hosting/${dep.targetId}`
                            : `/dashboard/containers/${dep.targetId}`
                        }
                      >
                        <Button variant="outline" size="sm" type="button">
                          Open Studio
                        </Button>
                      </Link>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'config' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Non-Secret Environment Configuration</CardTitle>
                  <CardDescription>
                    Safe integration placeholders generated from connected resources. Passwords and secrets are never embedded in starter downloads or this view.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <pre className="overflow-x-auto rounded-md bg-muted p-4 text-xs">
                    {buildSafeEnvPreview(app)}
                  </pre>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Local Development Quickstart</CardTitle>
                  <CardDescription>
                    Download the starter archive and run it locally against your connected Developer Cloud services.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <pre className="overflow-x-auto rounded-md bg-muted p-4 text-xs">
{`# 1. Extract the downloaded starter ZIP
unzip ${app.slug}-starter.zip -d ${app.slug}
cd ${app.slug}

# 2. Copy .env.example to .env and fill in any secret credentials from Resource Studio
cp .env.example .env

# 3. Install dependencies and build
npm install
npm run build`}
                  </pre>
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'activity' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Application Activity Timeline</CardTitle>
                <CardDescription>Recent orchestration, deployment, and lifecycle audit events.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {app.activity?.length ? (
                  app.activity.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <span className="font-mono text-xs">{ev.action}</span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No activity events recorded yet.</p>
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              {app.definition?.limitations?.length ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Template Guardrails & Limitations</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                      {app.definition.limitations.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ) : null}

              <Card className="border-destructive/40">
                <CardHeader>
                  <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
                  <CardDescription>
                    Archiving hides the application orchestration record while preserving all cloud resources. Cleanup deletes only resources created by this application and preserves any attached existing resources.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  {canManage && app.status !== 'ARCHIVED' ? (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
                      <div>
                        <div className="text-sm font-medium">Archive Application</div>
                        <div className="text-xs text-muted-foreground">
                          Preserves all connected databases, buckets, auth realms, and static sites.
                        </div>
                      </div>
                      <Button variant="outline" onClick={() => void handleArchive()} disabled={busy}>
                        <Archive className="mr-1.5 h-4 w-4" />
                        Archive
                      </Button>
                    </div>
                  ) : null}

                  {canAdmin ? (
                    <div className="space-y-3 rounded-lg border border-destructive/40 p-4">
                      <div>
                        <div className="text-sm font-medium text-destructive">
                          Delete Application & Created Resources
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Type <span className="font-mono font-semibold">{app.name}</span> to confirm cleanup of application-created resources. Attached existing resources will not be deleted.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={confirmCleanupName}
                          onChange={(e) => setConfirmCleanupName(e.target.value)}
                          placeholder={app.name}
                          className="max-w-xs"
                        />
                        <Button
                          variant="destructive"
                          disabled={busy || confirmCleanupName.trim() !== app.name}
                          onClick={() => void handleCleanup()}
                        >
                          <Trash2 className="mr-1.5 h-4 w-4" />
                          Cleanup & Delete
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
