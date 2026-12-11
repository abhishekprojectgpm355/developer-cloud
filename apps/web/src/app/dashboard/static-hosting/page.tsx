'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Globe,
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
  createStaticSite,
  listStaticSites,
  type StaticSiteItem,
} from '@/lib/static-hosting-client';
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

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sanitizeSubdomainPreview(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export default function StaticHostingPage() {
  const { activeWorkspace } = useDashboardUser();
  const [sites, setSites] = React.useState<StaticSiteItem[]>([]);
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
  const [submitting, setSubmitting] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canCreate = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [siteList, quotaRes, projectList] = await Promise.all([
        listStaticSites(activeWorkspace.id),
        getWorkspaceQuotas(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setSites(siteList);
      setQuotas(quotaRes);
      setProjects(projectList);
      if (!selectedProjectId && projectList.length > 0) {
        setSelectedProjectId(projectList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load static websites');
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
    const hasPending = sites.some((s) => s.status === 'PROVISIONING' || s.status === 'DELETING');
    if (!hasPending) return;
    const timer = setInterval(() => {
      void loadData();
    }, 2000);
    return () => clearInterval(timer);
  }, [sites, loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedProjectId || !selectedEnvId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await createStaticSite(activeWorkspace.id, {
        projectId: selectedProjectId,
        environmentId: selectedEnvId,
        name: name.trim(),
        subdomain: subdomain.trim() || undefined,
      });
      const siteLabel = name.trim();
      const hostLabel = previewSubdomain ? `${previewSubdomain}.devcloud.test` : 'assigned subdomain';
      setShowCreate(false);
      setName('');
      setSubdomain('');
      setNotice(`Provisioning static website "${siteLabel}" (${hostLabel})...`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create static website');
    } finally {
      setSubmitting(false);
    }
  }

  const staticSiteQuota = quotas?.quotas.find((q) => q.resourceType === 'STATIC_SITE');
  const previewSubdomain = sanitizeSubdomainPreview(subdomain || name);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Static Website Hosting</h1>
          <p className="text-sm text-muted-foreground">
            Deploy static HTML, CSS, and JavaScript sites to isolated subdomains.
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
              New Static Website
            </Button>
          ) : null}
        </div>
      </div>

      {staticSiteQuota ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Static Websites Quota</CardDescription>
              <CardTitle className="text-xl">
                {staticSiteQuota.reserved.count} / {staticSiteQuota.limits.maxCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Active and provisioning static websites in this workspace.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Local DNS & Subdomain Zone</CardDescription>
              <CardTitle className="text-xl font-mono">*.devcloud.test</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Local DNS resolves wildcard subdomains on <span className="font-mono">127.0.0.1:15353</span>.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Website Access</CardDescription>
              <CardTitle className="text-xl font-mono">HTTP :8088 / HTTPS :8443</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Local HTTPS uses an internal development CA (browsers warn unless the root CA is trusted).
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
            <CardTitle>Create Static Website</CardTitle>
            <CardDescription>
              Allocate a unique subdomain and deployment directory for your static site.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="site-project">Project</Label>
                <select
                  id="site-project"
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
                <Label htmlFor="site-env">Environment</Label>
                <select
                  id="site-env"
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
                <Label htmlFor="site-name">Website Name</Label>
                <Input
                  id="site-name"
                  placeholder="Portfolio Site"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-subdomain">Subdomain (optional)</Label>
                <Input
                  id="site-subdomain"
                  placeholder="portfolio"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Preview:{' '}
                  <span className="font-mono text-foreground">
                    {previewSubdomain ? `${previewSubdomain}.devcloud.test` : '<subdomain>.devcloud.test'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 md:col-span-2">
                <Button type="submit" disabled={submitting || !selectedEnvId || !name.trim()}>
                  {submitting ? 'Provisioning...' : 'Create Website'}
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading && sites.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading static websites...
          </CardContent>
        </Card>
      ) : sites.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <Globe className="h-10 w-10 text-muted-foreground" />
            <div>
              <p className="font-medium">No static websites yet</p>
              <p className="text-sm text-muted-foreground">
                Create a static website, upload a ZIP bundle with index.html, and serve it on a local subdomain.
              </p>
            </div>
            {canCreate ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Static Website
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sites.map((site) => {
            const activeDeployment = site.deployments.find((d) => d.id === site.activeDeploymentId);
            return (
              <Card key={site.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-lg">
                        <Globe className="h-4 w-4 text-muted-foreground" />
                        {site.name}
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-xs">
                        {site.hostingEndpoints.httpUrl ?? site.hostingEndpoints.httpsUrl ?? 'Not published'}
                      </CardDescription>
                    </div>
                    <Badge variant={statusBadgeVariant(site.status)}>{site.status}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                    <div>
                      <span className="block font-medium text-foreground">Environment</span>
                      {site.environment?.project?.name ?? 'Project'} / {site.environment?.name ?? 'Env'}
                    </div>
                    <div>
                      <span className="block font-medium text-foreground">Active Version</span>
                      {activeDeployment ? `v${activeDeployment.versionNumber}` : 'No deployment yet'}
                    </div>
                    <div>
                      <span className="block font-medium text-foreground">SPA Routing</span>
                      {site.spaMode ? 'Enabled (index.html fallback)' : 'Disabled (strict files)'}
                    </div>
                    <div>
                      <span className="block font-medium text-foreground">Retained Storage</span>
                      {formatBytes(site.retainedBytes)} ({site.deployments.length}/{site.maxRetainedDeployments})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                    <div className="flex items-center gap-2">
                      {site.hostingEndpoints.httpUrl ? (
                        <a
                          href={site.hostingEndpoints.httpUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          Open live site
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                      {site.hostingEndpoints.httpsUrl ? (
                        <a
                          href={site.hostingEndpoints.httpsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                        >
                          HTTPS :{site.hostingEndpoints.httpsPort}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                    <Link href={`/dashboard/static-hosting/${site.id}`}>
                      <Button size="sm" variant="outline">
                        Manage Site
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
