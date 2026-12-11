'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileArchive,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  activateSiteDeployment,
  clearSiteBackendRoutes,
  deleteSiteDeployment,
  deleteStaticSite,
  disableSitePreview,
  enableSitePreview,
  getSiteBackendRoutes,
  getStaticSite,
  listSiteDeploymentFiles,
  removeCustomDomain,
  requestCustomDomain,
  setPrimarySiteDomain,
  setSiteBackendRoutes,
  updateStaticSiteConfig,
  uploadSiteDeploymentZip,
  verifyCustomDomain,
  type StaticHostingStructuredConfig,
  type StaticSiteItem,
} from '@/lib/static-hosting-client';
import { listContainerApps, type ContainerAppItem } from '@/lib/container-hosting-client';
import { statusBadgeVariant } from '@/lib/resource-client';

type SiteTab =
  | 'overview'
  | 'deployments'
  | 'previews'
  | 'domains'
  | 'configuration'
  | 'activity'
  | 'settings';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function badgeVariant(status: string): 'default' | 'secondary' | 'success' | 'warning' {
  if (status === 'READY' || status === 'ACTIVE' || status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED' || status === 'DELETION_FAILED') return 'warning';
  return 'secondary';
}

export default function StaticSiteDetailPage() {
  const params = useParams<{ siteId: string }>();
  const router = useRouter();
  const siteId = params?.siteId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [site, setSite] = React.useState<StaticSiteItem | null>(null);
  const [activeTab, setActiveTab] = React.useState<SiteTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [backendApps, setBackendApps] = React.useState<ContainerAppItem[]>([]);
  const [targetAppId, setTargetAppId] = React.useState('');
  const [routePrefixes, setRoutePrefixes] = React.useState('/api/*, /auth/*');
  const [activeBackendHostname, setActiveBackendHostname] = React.useState<string | null>(null);

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState(0);

  const [inspectedDepId, setInspectedDepId] = React.useState<string | null>(null);
  const [inspectedFiles, setInspectedFiles] = React.useState<Array<{ path: string; sizeBytes: number }>>([]);

  const [customHostname, setCustomHostname] = React.useState('');
  const [confirmDeleteName, setConfirmDeleteName] = React.useState('');

  const [spaMode, setSpaMode] = React.useState(true);
  const [config, setConfig] = React.useState<StaticHostingStructuredConfig>({
    indexDocument: 'index.html',
    redirects: [],
    responseHeadersPreset: 'STANDARD',
    cacheControlPreset: 'BALANCED',
  });
  const [redirFrom, setRedirFrom] = React.useState('');
  const [redirTo, setRedirTo] = React.useState('');
  const [redirStatus, setRedirStatus] = React.useState<301 | 302>(302);

  const canDeploy =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canDelete =
    activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadSite = React.useCallback(async () => {
    if (!activeWorkspace || !siteId) return;
    setLoading(true);
    try {
      const [detail, apps, routesRes] = await Promise.all([
        getStaticSite(activeWorkspace.id, siteId),
        listContainerApps(activeWorkspace.id).catch(() => []),
        getSiteBackendRoutes(activeWorkspace.id, siteId).catch(() => null),
      ]);
      setSite(detail);
      setSpaMode(detail.spaMode);
      if (detail.config) setConfig(detail.config);
      setBackendApps(apps.filter((a) => a.workloadType !== 'BACKGROUND_WORKER' && a.status === 'READY'));
      if (routesRes?.backendRoutes) {
        setTargetAppId(routesRes.backendRoutes.targetContainerAppId);
        setRoutePrefixes(routesRes.backendRoutes.pathPrefixes.join(', '));
        setActiveBackendHostname(routesRes.backendRoutes.targetHostname);
      } else {
        setActiveBackendHostname(null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load static site');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, siteId]);

  React.useEffect(() => {
    void loadSite();
  }, [loadSite]);

  async function handleSaveBackendRoutes(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !site || !targetAppId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const pathPrefixes = routePrefixes
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const res = await setSiteBackendRoutes(activeWorkspace.id, site.id, {
        targetContainerAppId: targetAppId,
        pathPrefixes,
      });
      setActiveBackendHostname(res.targetHostname);
      setNotice(`Same-origin backend routes updated (${res.pathPrefixes.join(', ')} → ${res.targetHostname}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save backend routes');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearBackendRoutes() {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await clearSiteBackendRoutes(activeWorkspace.id, site.id);
      setTargetAppId('');
      setActiveBackendHostname(null);
      setNotice('Backend routes cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear backend routes');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadZip(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !site || !selectedFile) return;
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setNotice(null);
    try {
      await uploadSiteDeploymentZip(activeWorkspace.id, site.id, selectedFile, setUploadProgress);
      setSelectedFile(null);
      setNotice('Deployment uploaded, validated, and activated.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleActivate(deploymentId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await activateSiteDeployment(activeWorkspace.id, site.id, deploymentId);
      setNotice('Active production deployment updated.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDeployment(deploymentId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteSiteDeployment(activeWorkspace.id, site.id, deploymentId);
      setNotice('Retained deployment deleted and storage quota released.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnablePreview(deploymentId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await enableSitePreview(activeWorkspace.id, site.id, deploymentId);
      setNotice(`Preview live at ${res.previewUrl}. Production routing unchanged.`);
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enable preview');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePreview(deploymentId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await disableSitePreview(activeWorkspace.id, site.id, deploymentId);
      setNotice('Preview deployment disabled.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove preview');
    } finally {
      setBusy(false);
    }
  }

  async function handleInspectFiles(deploymentId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    try {
      const res = await listSiteDeploymentFiles(activeWorkspace.id, site.id, deploymentId);
      setInspectedDepId(deploymentId);
      setInspectedFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect artifact files');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !site || !customHostname.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await requestCustomDomain(activeWorkspace.id, site.id, customHostname.trim());
      setCustomHostname('');
      setNotice('Custom domain registered. Add the TXT record and click Verify.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Domain registration failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyDomain(domainId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await verifyCustomDomain(activeWorkspace.id, site.id, domainId);
      setNotice('Domain ownership verification check completed.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSetPrimaryDomain(domainId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await setPrimarySiteDomain(activeWorkspace.id, site.id, domainId);
      setNotice('Primary domain updated.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set primary domain');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveDomain(domainId: string) {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await removeCustomDomain(activeWorkspace.id, site.id, domainId);
      setNotice('Custom domain removed.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove domain');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateStaticSiteConfig(activeWorkspace.id, site.id, { spaMode, config });
      setSpaMode(updated.spaMode);
      setConfig(updated.config);
      setNotice('Hosting configuration validated and synced.');
      await loadSite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSite() {
    if (!activeWorkspace || !site) return;
    setBusy(true);
    setError(null);
    try {
      await deleteStaticSite(activeWorkspace.id, site.id, confirmDeleteName.trim());
      router.push('/dashboard/static-hosting');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete site');
      setBusy(false);
    }
  }

  const activeDep = site?.deployments.find((d) => d.id === site.activeDeploymentId) ?? null;
  const previewDeps = site?.deployments.filter((d) => d.previewEnabled) ?? [];

  const tabs: Array<{ id: SiteTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Globe },
    { id: 'deployments', label: `Deployments (${site?.deployments.length ?? 0})`, icon: Layers },
    { id: 'previews', label: `Preview Deployments (${previewDeps.length})`, icon: Eye },
    { id: 'domains', label: `Domains (${site?.domains.length ?? 0})`, icon: Globe },
    { id: 'configuration', label: 'Configuration', icon: Sliders },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/dashboard/static-hosting"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Static Hosting
          </Link>
          {site ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">{site.name}</h1>
              <Badge variant={statusBadgeVariant(site.status)}>{site.status}</Badge>
              {activeDep ? <Badge variant="success">Active v{activeDep.versionNumber}</Badge> : null}
            </div>
          ) : (
            <h1 className="text-2xl font-semibold tracking-tight">Static Site Studio</h1>
          )}
          {site ? (
            <p className="text-xs text-muted-foreground">
              {site.environment?.project?.name ?? 'Project'} / {site.environment?.name ?? 'Env'} •{' '}
              <span className="font-mono">{site.hostingEndpoints.httpUrl ?? site.hostingEndpoints.httpsUrl ?? 'Not published'}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadSite()} disabled={loading || busy}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {site?.hostingEndpoints.httpUrl ? (
            <a href={site.hostingEndpoints.httpUrl} target="_blank" rel="noreferrer">
              <Button size="sm" type="button">
                Open Live Site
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

      {loading && !site ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading static site...
          </CardContent>
        </Card>
      ) : !site ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Static site not found.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <Button
                  key={tab.id}
                  variant={activeTab === tab.id ? 'default' : 'ghost'}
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
                    <CardDescription>Active Version</CardDescription>
                    <CardTitle className="text-xl">
                      {activeDep ? `v${activeDep.versionNumber}` : 'None'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {activeDep ? `${activeDep.fileCount} files • ${formatBytes(activeDep.extractedBytes)}` : 'Upload a ZIP'}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Retained Storage</CardDescription>
                    <CardTitle className="text-xl">{formatBytes(site.retainedBytes)}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Max {site.maxRetainedDeployments} retained versions
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>SPA Routing</CardDescription>
                    <CardTitle className="text-xl">{site.spaMode ? 'Enabled' : 'Disabled'}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Index: {config.indexDocument}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Active Previews</CardDescription>
                    <CardTitle className="text-xl">{previewDeps.length} / 3</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Isolated preview environments
                  </CardContent>
                </Card>
              </div>

              {canDeploy && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Upload className="h-4 w-4" />
                      Deploy Static ZIP Archive
                    </CardTitle>
                    <CardDescription>
                      Validated for path traversal, symlinks, and nested archives. Browser-visible static files cannot safely contain server secrets.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleUploadZip} className="flex flex-wrap items-center gap-3">
                      <Input
                        type="file"
                        accept=".zip,application/zip"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                        className="max-w-sm"
                      />
                      <Button type="submit" disabled={!selectedFile || uploading}>
                        {uploading ? `Uploading ${uploadProgress}%...` : 'Upload & Publish'}
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {activeTab === 'deployments' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Deployment History & Rollback</CardTitle>
                  <CardDescription>
                    Retaining up to {site.maxRetainedDeployments} deployments ({formatBytes(site.retainedBytes)} used).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {site.deployments.map((dep) => {
                    const isActive = site.activeDeploymentId === dep.id;
                    return (
                      <div
                        key={dep.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">v{dep.versionNumber}</span>
                            <Badge variant={badgeVariant(dep.status)}>{dep.status}</Badge>
                            {isActive ? <Badge variant="success">Active Production</Badge> : null}
                            {dep.previewEnabled ? <Badge variant="default">Preview Active</Badge> : null}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {dep.fileCount} files • {formatBytes(dep.extractedBytes)} extracted •{' '}
                            {new Date(dep.createdAt).toLocaleString()}
                          </div>
                          {dep.errorMessage ? (
                            <p className="text-xs text-destructive">{dep.errorMessage}</p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleInspectFiles(dep.id)}
                          >
                            <FileArchive className="mr-1.5 h-3.5 w-3.5" />
                            Inspect Files
                          </Button>
                          {canDeploy && (dep.status === 'READY' || dep.status === 'SUPERSEDED') && !dep.previewEnabled ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleEnablePreview(dep.id)}
                            >
                              <Eye className="mr-1.5 h-3.5 w-3.5" />
                              Preview
                            </Button>
                          ) : null}
                          {canDeploy && !isActive && (dep.status === 'READY' || dep.status === 'SUPERSEDED') ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleActivate(dep.id)}
                            >
                              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                              {dep.status === 'SUPERSEDED' ? 'Rollback' : 'Activate'}
                            </Button>
                          ) : null}
                          {canDeploy && !isActive ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleDeleteDeployment(dep.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              {inspectedDepId ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Artifact File Inspection ({inspectedDepId})</CardTitle>
                    <CardDescription>Showing up to 100 extracted files on disk.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {inspectedFiles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No files found.</p>
                    ) : (
                      <div className="max-h-64 space-y-1 overflow-y-auto rounded bg-muted p-3 font-mono text-xs">
                        {inspectedFiles.map((f) => (
                          <div key={f.path} className="flex justify-between gap-4">
                            <span>{f.path}</span>
                            <span className="text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}

          {activeTab === 'previews' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Preview Deployments (Max 3 Active)</CardTitle>
                  <CardDescription>
                    Preview URLs are served on isolated hostnames without changing your active deployment. Preview URLs are accessible to anyone with the URL on this host and are not registered as OAuth redirect origins.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {previewDeps.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No active previews. Enable a preview from the Deployments tab.
                    </p>
                  ) : (
                    previewDeps.map((dep) => (
                      <div
                        key={dep.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">v{dep.versionNumber}</span>
                            <Badge variant="default">Preview Active</Badge>
                          </div>
                          {dep.previewUrl ? (
                            <a
                              href={dep.previewUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block font-mono text-xs text-primary hover:underline"
                            >
                              {dep.previewUrl}
                            </a>
                          ) : null}
                          <div className="text-xs text-muted-foreground">
                            Expires:{' '}
                            {dep.previewExpiresAt
                              ? new Date(dep.previewExpiresAt).toLocaleString()
                              : '7 days'}
                          </div>
                        </div>
                        {canDeploy ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleDisablePreview(dep.id)}
                          >
                            Remove Preview
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'domains' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Domains & TLS Status</CardTitle>
                  <CardDescription>
                    {site.hostingEndpoints.httpsNotice} Unverified custom domains are never routed.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {canDeploy ? (
                    <form onSubmit={handleAddDomain} className="flex flex-wrap items-center gap-2">
                      <Input
                        value={customHostname}
                        onChange={(e) => setCustomHostname(e.target.value)}
                        placeholder="docs.example.com"
                        className="max-w-xs"
                      />
                      <Button type="submit" size="sm" disabled={busy || !customHostname.trim()}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                        Register Domain
                      </Button>
                    </form>
                  ) : null}

                  <div className="space-y-3">
                    {site.domains.map((dom) => (
                      <div
                        key={dom.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-medium">{dom.hostname}</span>
                            <Badge variant={badgeVariant(dom.status)}>{dom.status}</Badge>
                            {dom.isPrimary ? <Badge variant="success">Primary</Badge> : null}
                            <Badge variant="secondary">
                              {dom.isCustom ? 'Custom' : 'Platform Default'}
                            </Badge>
                          </div>
                          {dom.isCustom && dom.status !== 'ACTIVE' && dom.verificationTxtName ? (
                            <div className="rounded bg-muted p-2 font-mono text-xs">
                              TXT {dom.verificationTxtName} = {dom.verificationTxtValue}
                            </div>
                          ) : null}
                          <div className="text-xs text-muted-foreground">
                            Routing: {dom.status === 'ACTIVE' ? 'Active route' : 'Not routed (unverified)'} • TLS: Local internal CA
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {canDeploy && dom.isCustom && dom.status !== 'ACTIVE' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleVerifyDomain(dom.id)}
                            >
                              Verify DNS
                            </Button>
                          ) : null}
                          {canDeploy && dom.status === 'ACTIVE' && !dom.isPrimary ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleSetPrimaryDomain(dom.id)}
                            >
                              Set Primary
                            </Button>
                          ) : null}
                          {canDeploy && dom.isCustom && !dom.isPrimary ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleRemoveDomain(dom.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'configuration' && (
            <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Static Hosting Configuration</CardTitle>
                <CardDescription>
                  Structured hosting settings (SPA fallback, index document, safe redirects, security header & cache presets). Arbitrary proxy directives are disallowed.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveConfig} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Index Document</Label>
                      <Input
                        value={config.indexDocument}
                        onChange={(e) => setConfig({ ...config, indexDocument: e.target.value })}
                        placeholder="index.html"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>SPA Routing Mode</Label>
                      <select
                        value={spaMode ? 'true' : 'false'}
                        onChange={(e) => setSpaMode(e.target.value === 'true')}
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      >
                        <option value="true">Enabled (fallback to index)</option>
                        <option value="false">Disabled (strict 404)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Response Headers Preset</Label>
                      <select
                        value={config.responseHeadersPreset}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            responseHeadersPreset: e.target.value as StaticHostingStructuredConfig['responseHeadersPreset'],
                          })
                        }
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      >
                        <option value="STANDARD">STANDARD (nosniff + SAMEORIGIN)</option>
                        <option value="STRICT_SECURITY">STRICT_SECURITY (+ Referrer & Permissions-Policy)</option>
                        <option value="CORS_PUBLIC">CORS_PUBLIC (+ Access-Control-Allow-Origin *)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Cache-Control Preset</Label>
                      <select
                        value={config.cacheControlPreset}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            cacheControlPreset: e.target.value as StaticHostingStructuredConfig['cacheControlPreset'],
                          })
                        }
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      >
                        <option value="BALANCED">BALANCED (default)</option>
                        <option value="NO_CACHE">NO_CACHE (no-store)</option>
                        <option value="IMMUTABLE_ASSETS">IMMUTABLE_ASSETS (max-age=3600)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-border p-4">
                    <div className="text-sm font-medium">Safe Redirect Rules ({config.redirects.length} / 20)</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={redirFrom}
                        onChange={(e) => setRedirFrom(e.target.value)}
                        placeholder="/old-path"
                        className="max-w-[160px]"
                      />
                      <Input
                        value={redirTo}
                        onChange={(e) => setRedirTo(e.target.value)}
                        placeholder="/new-path"
                        className="max-w-[160px]"
                      />
                      <select
                        value={redirStatus}
                        onChange={(e) => setRedirStatus(Number(e.target.value) === 301 ? 301 : 302)}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                      >
                        <option value={302}>302</option>
                        <option value={301}>301</option>
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (!redirFrom.trim() || !redirTo.trim()) return;
                          setConfig({
                            ...config,
                            redirects: [
                              ...config.redirects,
                              { from: redirFrom.trim(), to: redirTo.trim(), status: redirStatus },
                            ],
                          });
                          setRedirFrom('');
                          setRedirTo('');
                        }}
                      >
                        Add Rule
                      </Button>
                    </div>
                    {config.redirects.map((r, idx) => (
                      <div key={`${r.from}-${idx}`} className="flex items-center justify-between text-xs font-mono">
                        <span>
                          {r.from} → {r.to} ({r.status})
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setConfig({
                              ...config,
                              redirects: config.redirects.filter((_, i) => i !== idx),
                            })
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                  </div>

                  {canDeploy ? (
                    <Button type="submit" disabled={busy}>
                      {busy ? 'Saving...' : 'Save Hosting Configuration'}
                    </Button>
                  ) : null}
                </form>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Same-Origin Backend Routing</CardTitle>
                <CardDescription>
                  Proxy selected path prefixes (such as /api/* or /auth/*) to an authorized web service in the same project and environment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveBackendRoutes} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Target Web Service</Label>
                      <select
                        value={targetAppId}
                        onChange={(e) => setTargetAppId(e.target.value)}
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      >
                        <option value="">Select authorized backend...</option>
                        {backendApps.map((app) => (
                          <option key={app.id} value={app.id}>
                            {app.name} ({app.defaultHostname})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Path Prefixes (comma-separated)</Label>
                      <Input
                        value={routePrefixes}
                        onChange={(e) => setRoutePrefixes(e.target.value)}
                        placeholder="/api/*, /auth/*"
                      />
                    </div>
                  </div>
                  {activeBackendHostname ? (
                    <p className="text-xs text-muted-foreground">
                      Active upstream: <span className="font-mono">{activeBackendHostname}</span>
                    </p>
                  ) : null}
                  {canDeploy ? (
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" disabled={busy || !targetAppId}>
                        {busy ? 'Saving...' : 'Save Backend Routes'}
                      </Button>
                      {activeBackendHostname ? (
                        <Button type="button" variant="outline" disabled={busy} onClick={handleClearBackendRoutes}>
                          Clear Routes
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </form>
              </CardContent>
            </Card>
            </div>
          )}

          {activeTab === 'activity' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Site Activity</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {site.operations?.length ? (
                  site.operations.map((op) => (
                    <div
                      key={op.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                    >
                      <span className="font-mono">{op.type}</span>
                      <div className="flex items-center gap-2">
                        <Badge variant={badgeVariant(op.status)}>{op.status}</Badge>
                        <span className="text-muted-foreground">
                          {new Date(op.createdAt).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No operations recorded.</p>
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && (
            <Card className="border-destructive/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-destructive">
                  <ShieldAlert className="h-4 w-4" />
                  Danger Zone
                </CardTitle>
                <CardDescription>
                  Deleting this static site removes its routing, published deployments, and custom domains.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {canDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={confirmDeleteName}
                      onChange={(e) => setConfirmDeleteName(e.target.value)}
                      placeholder={site.name}
                      className="max-w-xs"
                    />
                    <Button
                      variant="destructive"
                      disabled={busy || confirmDeleteName.trim() !== site.name}
                      onClick={() => void handleDeleteSite()}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" />
                      Delete Static Site
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Only workspace OWNER/ADMIN can delete sites.</p>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
