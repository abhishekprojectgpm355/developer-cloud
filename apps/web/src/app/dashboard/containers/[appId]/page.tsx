'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Box,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  HeartPulse,
  KeyRound,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  activateContainerDeployment,
  addCustomDomain,
  attachContainerVolume,
  bindContainerService,
  bulkImportContainerEnvVars,
  connectContainerGit,
  createContainerVolume,
  deleteContainerApp,
  deleteContainerEnvVar,
  deleteContainerVolume,
  deployContainerFromGit,
  deployContainerVersion,
  detachContainerVolume,
  getContainerApp,
  getContainerLogs,
  getContainerStats,
  listApprovedImages,
  listContainerVolumes,
  removeCustomDomain,
  renewDomainCertificate,
  restartContainerApp,
  setContainerEnvVars,
  startContainerApp,
  stopContainerApp,
  unbindContainerService,
  updateContainerHealthConfig,
  verifyCustomDomain,
  type ApprovedContainerImageItem,
  type ContainerAppItem,
  type ContainerVolumeItem,
} from '@/lib/container-hosting-client';
import { statusBadgeVariant } from '@/lib/resource-client';

type ContainerTab =
  | 'overview'
  | 'deployments'
  | 'runtime'
  | 'env'
  | 'storage'
  | 'domains'
  | 'logs'
  | 'metrics'
  | 'settings';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function badgeVariant(status: string): 'default' | 'secondary' | 'success' | 'warning' {
  if (status === 'READY' || status === 'ACTIVE' || status === 'RUNNING' || status === 'HEALTHY' || status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED' || status === 'UNHEALTHY' || status === 'DELETION_FAILED') return 'warning';
  return 'secondary';
}

export default function ContainerAppDetailPage() {
  const params = useParams<{ appId: string }>();
  const router = useRouter();
  const appId = params?.appId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [app, setApp] = React.useState<ContainerAppItem | null>(null);
  const [images, setImages] = React.useState<ApprovedContainerImageItem[]>([]);
  const [activeTab, setActiveTab] = React.useState<ContainerTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Deploy state
  const [deployImageKey, setDeployImageKey] = React.useState('');

  // Logs state
  const [logs, setLogs] = React.useState<string[]>([]);
  const [logNotice, setLogNotice] = React.useState<string | null>(null);
  const [logTail, setLogTail] = React.useState(100);
  const [logSearch, setLogSearch] = React.useState('');
  const [liveTail, setLiveTail] = React.useState(false);

  // Metrics state
  const [stats, setStats] = React.useState<Awaited<ReturnType<typeof getContainerStats>> | null>(null);
  const [autoPollMetrics, setAutoPollMetrics] = React.useState(false);

  // Env vars state
  const [envKey, setEnvKey] = React.useState('');
  const [envValue, setEnvValue] = React.useState('');
  const [envSecret, setEnvSecret] = React.useState(false);
  const [envRequired, setEnvRequired] = React.useState(false);
  const [envSecretId, setEnvSecretId] = React.useState('');
  const [workspaceSecrets, setWorkspaceSecrets] = React.useState<Array<{ id: string; name: string; status: string }>>([]);
  const [bulkText, setBulkText] = React.useState('');
  const [bulkSecret, setBulkSecret] = React.useState(false);
  const [envDeployPending, setEnvDeployPending] = React.useState(false);

  // Runtime & Health check state
  const [hcPort, setHcPort] = React.useState(80);
  const [hcPath, setHcPath] = React.useState('/');
  const [hcInterval, setHcInterval] = React.useState(30);
  const [hcTimeout, setHcTimeout] = React.useState(5);
  const [hcRetries, setHcRetries] = React.useState(3);
  const [hcGrace, setHcGrace] = React.useState(10);
  const [startupTimeout, setStartupTimeout] = React.useState(30);
  const [cpuMillicores, setCpuMillicores] = React.useState(250);
  const [memoryMb, setMemoryMb] = React.useState(256);

  // Persistent storage state
  const [volumes, setVolumes] = React.useState<ContainerVolumeItem[]>([]);
  const [volName, setVolName] = React.useState('');
  const [volMountPath, setVolMountPath] = React.useState('/data');
  const [volSizeMb, setVolSizeMb] = React.useState(128);
  const [confirmVolDelete, setConfirmVolDelete] = React.useState<Record<string, string>>({});

  // Custom domains state
  const [customHostname, setCustomHostname] = React.useState('');
  const [verifyTokens, setVerifyTokens] = React.useState<Record<string, string>>({});

  // Service connectivity state
  const [workspaceResources, setWorkspaceResources] = React.useState<Array<{ id: string; name: string; type: string; status: string }>>([]);
  const [bindResourceId, setBindResourceId] = React.useState('');
  const [bindPrefix, setBindPrefix] = React.useState('');

  // Git deployment state
  const [workspaceRepos, setWorkspaceRepos] = React.useState<Array<{ id: string; name: string; defaultBranch: string }>>([]);
  const [gitRepoId, setGitRepoId] = React.useState('');
  const [gitBranch, setGitBranch] = React.useState('main');
  const [gitSourceDir, setGitSourceDir] = React.useState('.');
  const [gitDockerfilePath, setGitDockerfilePath] = React.useState('Dockerfile');
  const [gitAutoDeploy, setGitAutoDeploy] = React.useState(false);
  const [newWebhookSecret, setNewWebhookSecret] = React.useState<string | null>(null);

  // Delete state
  const [confirmDeleteName, setConfirmDeleteName] = React.useState('');

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canDelete =
    activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadApp = React.useCallback(async () => {
    if (!activeWorkspace || !appId) return;
    setLoading(true);
    try {
      const [detail, imgs] = await Promise.all([
        getContainerApp(activeWorkspace.id, appId),
        listApprovedImages(activeWorkspace.id),
      ]);
      setApp(detail);
      setImages(imgs);
      setDeployImageKey(detail.approvedImageKey);
      setHcPort(detail.healthCheck?.port ?? detail.containerPort);
      setHcPath(detail.healthCheck?.path ?? detail.healthCheckPath);
      setHcInterval(detail.healthCheck?.intervalSeconds ?? 30);
      setHcTimeout(detail.healthCheck?.timeoutSeconds ?? 5);
      setHcRetries(detail.healthCheck?.retries ?? 3);
      setHcGrace(detail.healthCheck?.startPeriodSeconds ?? 10);
      setStartupTimeout(detail.healthCheck?.startupTimeoutSeconds ?? 30);
      setCpuMillicores(detail.limits?.cpuMillicores ?? 250);
      setMemoryMb(detail.limits?.memoryMb ?? 256);
      setVolumes(detail.volumes ?? []);
      if (detail.gitConfig) {
        setGitRepoId(detail.gitConfig.repositoryId ?? '');
        setGitBranch(detail.gitConfig.branch ?? 'main');
        setGitSourceDir(detail.gitConfig.sourceDir ?? '.');
        setGitDockerfilePath(detail.gitConfig.dockerfilePath ?? 'Dockerfile');
        setGitAutoDeploy(Boolean(detail.gitConfig.autoDeployEnabled));
      }
      setError(null);
      fetch(`/api/v1/workspaces/${activeWorkspace.id}/repositories`, { credentials: 'include', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : []))
        .then((repos: Array<{ id: string; name: string; defaultBranch: string }>) => {
          if (Array.isArray(repos)) setWorkspaceRepos(repos);
        })
        .catch(() => undefined);
      fetch(`/api/v1/workspaces/${activeWorkspace.id}/resources`, { credentials: 'include', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : []))
        .then((resList: Array<{ id: string; name: string; type: string; status: string }>) => {
          if (Array.isArray(resList)) {
            setWorkspaceResources(
              resList.filter(
                (r) =>
                  r.status === 'READY' &&
                  ['POSTGRESQL', 'OBJECT_STORAGE', 'CACHE_INSTANCE', 'MESSAGE_QUEUE', 'APP_AUTH'].includes(r.type),
              ),
            );
          }
        })
        .catch(() => undefined);
      fetch(`/api/v1/workspaces/${activeWorkspace.id}/secrets`, { credentials: 'include', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : []))
        .then((secs: Array<{ id: string; name: string; status: string }>) => {
          if (Array.isArray(secs)) setWorkspaceSecrets(secs.filter((s) => s.status === 'ACTIVE'));
        })
        .catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load container application');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, appId]);

  React.useEffect(() => {
    void loadApp();
  }, [loadApp]);

  const loadLogs = React.useCallback(async () => {
    if (!activeWorkspace || !appId) return;
    try {
      const res = await getContainerLogs(activeWorkspace.id, appId, logTail, logSearch);
      setLogs(res.lines);
      setLogNotice(res.notice ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read logs');
    }
  }, [activeWorkspace, appId, logTail, logSearch]);

  const loadStats = React.useCallback(async () => {
    if (!activeWorkspace || !appId) return;
    try {
      const res = await getContainerStats(activeWorkspace.id, appId);
      setStats(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read metrics');
    }
  }, [activeWorkspace, appId]);

  React.useEffect(() => {
    if (activeTab === 'logs') void loadLogs();
    if (activeTab === 'metrics') void loadStats();
    if (activeTab === 'storage' && activeWorkspace && appId) {
      listContainerVolumes(activeWorkspace.id, appId).then(setVolumes).catch(() => undefined);
    }
  }, [activeTab, loadLogs, loadStats, activeWorkspace, appId]);

  // Bounded live tail (every 5s, auto-stops after 60s)
  React.useEffect(() => {
    if (!liveTail || activeTab !== 'logs') return;
    const interval = setInterval(() => void loadLogs(), 5000);
    const stopTimer = setTimeout(() => setLiveTail(false), 60000);
    return () => {
      clearInterval(interval);
      clearTimeout(stopTimer);
    };
  }, [liveTail, activeTab, loadLogs]);

  // Bounded metrics polling (every 10s, auto-stops after 60s)
  React.useEffect(() => {
    if (!autoPollMetrics || activeTab !== 'metrics') return;
    const interval = setInterval(() => void loadStats(), 10000);
    const stopTimer = setTimeout(() => setAutoPollMetrics(false), 60000);
    return () => {
      clearInterval(interval);
      clearTimeout(stopTimer);
    };
  }, [autoPollMetrics, activeTab, loadStats]);

  async function runAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMsg);
      await loadApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddEnv(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !app || !envKey.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await setContainerEnvVars(activeWorkspace.id, app.id, [
        {
          key: envKey.trim(),
          value: envSecretId ? undefined : envValue,
          isSecret: envSecret || Boolean(envSecretId),
          isRequired: envRequired,
          secretId: envSecretId || null,
        },
      ]);
      setEnvKey('');
      setEnvValue('');
      setEnvSecretId('');
      setEnvRequired(false);
      setEnvDeployPending(true);
      setNotice('Environment variable saved. Redeploy to apply to running container.');
      await loadApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save variable');
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !app || !bulkText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await bulkImportContainerEnvVars(activeWorkspace.id, app.id, bulkText, bulkSecret);
      setBulkText('');
      setEnvDeployPending(true);
      setNotice('Bulk environment variables imported. Redeploy to apply.');
      await loadApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveHealth(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !app) return;
    await runAction(
      () =>
        updateContainerHealthConfig(activeWorkspace.id, app.id, {
          containerPort: hcPort,
          healthCheckPath: hcPath,
          healthIntervalSeconds: hcInterval,
          healthTimeoutSeconds: hcTimeout,
          healthRetries: hcRetries,
          healthStartPeriodSeconds: hcGrace,
          startupTimeoutSeconds: startupTimeout,
          cpuMillicoresLimit: cpuMillicores,
          memoryMbLimit: memoryMb,
        }),
      'Runtime & health configuration saved. Deploy a new version to apply changes.',
    );
  }

  function handleDownloadLogs() {
    const blob = new Blob([logs.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${app?.slug ?? 'container'}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs: Array<{ id: ContainerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Box },
    { id: 'deployments', label: `Deployments (${app?.deployments.length ?? 0})`, icon: Layers },
    { id: 'runtime', label: 'Runtime Config', icon: HeartPulse },
    { id: 'env', label: `Env Vars (${app?.envVars.length ?? 0})`, icon: KeyRound },
    { id: 'storage', label: `Storage (${volumes.length})`, icon: HardDrive },
    { id: 'domains', label: `Domains (${app?.domains.length ?? 0})`, icon: Globe },
    { id: 'logs', label: 'Logs', icon: Terminal },
    { id: 'metrics', label: 'Metrics', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/dashboard/containers"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Container Hosting
          </Link>
          {app ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">{app.name}</h1>
              <Badge variant={badgeVariant(app.runtimeState)}>Process: {app.runtimeState}</Badge>
              <Badge variant={badgeVariant(app.healthStatus)}>Health: {app.healthStatus}</Badge>
            </div>
          ) : (
            <h1 className="text-2xl font-semibold tracking-tight">Container Application</h1>
          )}
          {app ? (
            <p className="text-xs text-muted-foreground">
              {app.environment?.project?.name ?? 'Project'} / {app.environment?.name ?? 'Env'} •{' '}
              <span className="font-mono">{app.imageReference}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadApp()} disabled={loading || busy}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {canManage && app ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || app.runtimeState === 'RUNNING'}
                onClick={() => void runAction(() => startContainerApp(activeWorkspace!.id, app.id), 'Container started.')}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Start
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || app.runtimeState !== 'RUNNING'}
                onClick={() => void runAction(() => stopContainerApp(activeWorkspace!.id, app.id), 'Container stopped.')}
              >
                <Square className="mr-1.5 h-3.5 w-3.5" />
                Stop
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || app.runtimeState !== 'RUNNING'}
                onClick={() => void runAction(() => restartContainerApp(activeWorkspace!.id, app.id), 'Container restarted.')}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Restart
              </Button>
            </>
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
            Loading container application...
          </CardContent>
        </Card>
      ) : !app ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Container application not found.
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
                    <CardDescription>Process vs Health</CardDescription>
                    <CardTitle className="text-lg">
                      {app.runtimeState} / {app.healthStatus}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Port {app.containerPort} • Probe {app.healthCheckPath}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Resource Limits</CardDescription>
                    <CardTitle className="text-lg">
                      {app.limits.cpuMillicores}m / {app.limits.memoryMb} MiB
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    PIDs: {app.limits.pids} • tmpfs: {app.limits.tmpfsMb} MiB
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Image Digest</CardDescription>
                    <CardTitle className="truncate font-mono text-sm">
                      {app.imageDigest ? app.imageDigest.slice(0, 24) : '—'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Trusted allowlist image
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>
                      {app.workloadType === 'BACKGROUND_WORKER' ? 'Workload Mode' : 'Ingress URL'}
                    </CardDescription>
                    <CardTitle className="truncate text-sm">
                      {app.workloadType === 'BACKGROUND_WORKER' ? (
                        'Background Worker (Private)'
                      ) : app.hostingEndpoints.httpUrl ? (
                        <a
                          href={app.hostingEndpoints.httpUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          Open Application URL <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        'Not routed'
                      )}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="truncate font-mono text-xs text-muted-foreground">
                    {app.workloadType === 'BACKGROUND_WORKER'
                      ? 'Internal runtime only · no public ingress'
                      : app.defaultHostname}
                  </CardContent>
                </Card>
              </div>

              {canManage ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Deploy Trusted Container Version</CardTitle>
                    <CardDescription>
                      Only approved allowlist images and verified platform builds are permitted.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center gap-3">
                    <select
                      value={deployImageKey}
                      onChange={(e) => setDeployImageKey(e.target.value)}
                      className="h-9 rounded-md border border-border bg-background px-2.5 text-sm"
                    >
                      {images.map((img) => (
                        <option key={img.key} value={img.key}>
                          {img.name} ({img.reference})
                        </option>
                      ))}
                    </select>
                    <Button
                      disabled={busy || !deployImageKey}
                      onClick={() =>
                        void runAction(
                          () =>
                            deployContainerVersion(activeWorkspace!.id, app.id, {
                              approvedImageKey: deployImageKey,
                            }),
                          'Container deployment triggered.',
                        )
                      }
                    >
                      {busy ? 'Deploying...' : 'Deploy New Version'}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}

          {activeTab === 'deployments' && (
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">Git Repository &amp; Automated Deployment</CardTitle>
                      <CardDescription>
                        Connect an authorized repository, configure branch/source directory, and deploy immutable commits.
                      </CardDescription>
                    </div>
                    <Badge variant={app.gitConfig?.trustedSourceApproved ? 'success' : 'warning'}>
                      {app.gitConfig?.trustedSourceApproved ? 'Trusted Source Approved' : 'Platform Approval Required'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {newWebhookSecret ? (
                    <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
                      <p className="font-semibold">Webhook Signing Secret (shown once):</p>
                      <code className="font-mono">{newWebhookSecret}</code>
                    </div>
                  ) : null}
                  {canDelete ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!activeWorkspace || !app || !gitRepoId) return;
                        void runAction(async () => {
                          const res = await connectContainerGit(activeWorkspace.id, app.id, {
                            repositoryId: gitRepoId,
                            branch: gitBranch.trim() || 'main',
                            sourceDir: gitSourceDir.trim() || '.',
                            dockerfilePath: gitDockerfilePath.trim() || 'Dockerfile',
                            autoDeployEnabled: gitAutoDeploy,
                          });
                          if (res.webhookSecret) setNewWebhookSecret(res.webhookSecret);
                        }, 'Git repository configuration saved.');
                      }}
                      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end"
                    >
                      <div className="space-y-1">
                        <Label>Repository</Label>
                        <select
                          value={gitRepoId}
                          onChange={(e) => setGitRepoId(e.target.value)}
                          className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                        >
                          <option value="">Select repository...</option>
                          {workspaceRepos.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label>Branch</Label>
                        <Input value={gitBranch} onChange={(e) => setGitBranch(e.target.value)} placeholder="main" />
                      </div>
                      <div className="space-y-1">
                        <Label>Source Directory</Label>
                        <Input value={gitSourceDir} onChange={(e) => setGitSourceDir(e.target.value)} placeholder="." />
                      </div>
                      <div className="space-y-1">
                        <Label>Dockerfile Path</Label>
                        <Input
                          value={gitDockerfilePath}
                          onChange={(e) => setGitDockerfilePath(e.target.value)}
                          placeholder="Dockerfile"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={gitAutoDeploy}
                            onChange={(e) => setGitAutoDeploy(e.target.checked)}
                          />
                          Auto-deploy
                        </label>
                        <Button type="submit" size="sm" disabled={busy || !gitRepoId}>
                          Save Git Config
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {canManage && app.gitConfig?.repositoryId ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <span className="text-xs text-muted-foreground">
                        Trigger a build and safe candidate deployment from <code className="font-mono">{app.gitConfig.branch}</code>
                      </span>
                      <Button
                        size="sm"
                        disabled={busy || !app.gitConfig.trustedSourceApproved}
                        onClick={() =>
                          void runAction(
                            () => deployContainerFromGit(activeWorkspace!.id, app.id, { branch: app.gitConfig?.branch ?? undefined }),
                            'Git build and safe deployment completed.',
                          )
                        }
                      >
                        {busy ? 'Deploying...' : 'Deploy from Git'}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Deployment Version History</CardTitle>
                  <CardDescription>
                    Retaining up to {app.limits.maxRetainedDeployments} versions.
                    {volumes.length > 0 ? ' Persistent volume data is preserved across deployments and is not reverted on rollback.' : ''}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {app.deployments.map((dep) => {
                    const isActive = app.activeDeploymentId === dep.id;
                    return (
                      <div
                        key={dep.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">v{dep.versionNumber}</span>
                            <Badge variant={badgeVariant(dep.status)}>{dep.status}</Badge>
                            {isActive ? <Badge variant="success">Active</Badge> : null}
                            {dep.rollbackFromDeploymentId ? <Badge variant="secondary">Rollback</Badge> : null}
                            {dep.gitCommitSha ? (
                              <Badge variant="secondary" className="font-mono">
                                {dep.gitBranch || 'git'}@{dep.gitCommitSha.slice(0, 7)}
                              </Badge>
                            ) : null}
                          </div>
                          {dep.gitCommitMessage ? (
                            <p className="text-xs text-muted-foreground">{dep.gitCommitMessage}</p>
                          ) : null}
                          <div className="font-mono text-xs text-muted-foreground">
                            Digest {dep.imageDigest.slice(0, 19)} • Port {dep.containerPort}
                          </div>
                          {dep.errorMessage ? (
                            <p className="text-xs text-destructive">{dep.errorMessage}</p>
                          ) : null}
                        </div>
                        {canManage && !isActive && (dep.status === 'READY' || dep.status === 'STOPPED' || dep.status === 'SUPERSEDED') ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                () => activateContainerDeployment(activeWorkspace!.id, app.id, dep.id),
                                `Rolled back to v${dep.versionNumber}.`,
                              )
                            }
                          >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            Rollback
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Automatic Recovery Events</CardTitle>
                  <CardDescription>
                    Background reconciliation between desired runtime state and actual container health.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {!app.recoveryEvents || app.recoveryEvents.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No recovery events recorded.</p>
                  ) : (
                    app.recoveryEvents.map((ev) => (
                      <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold">{ev.eventType}</span>
                            <Badge variant={badgeVariant(ev.status)}>{ev.status}</Badge>
                          </div>
                          <p className="text-muted-foreground">{ev.message}</p>
                        </div>
                        <span className="text-muted-foreground">{new Date(ev.createdAt).toLocaleString()}</span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'logs' && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">Container Logs</CardTitle>
                    <CardDescription>
                      {logNotice ?? 'Bounded plain-text container logs via runtime-agent.'}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={liveTail ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setLiveTail((v) => !v)}
                    >
                      {liveTail ? 'Stop Live Tail (60s cap)' : 'Live Tail'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void loadLogs()}>
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      Refresh
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={logs.length === 0}
                      onClick={() => void navigator.clipboard?.writeText(logs.join('\n'))}
                    >
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                      Copy
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={logs.length === 0}
                      onClick={handleDownloadLogs}
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      Download
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Filter retrieved log lines..."
                    className="max-w-xs"
                  />
                  <select
                    value={logTail}
                    onChange={(e) => setLogTail(Number(e.target.value))}
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value={50}>Last 50 lines</option>
                    <option value={100}>Last 100 lines</option>
                    <option value={250}>Last 250 lines</option>
                    <option value={500}>Last 500 lines</option>
                  </select>
                </div>
                <pre className="max-h-96 overflow-auto rounded-md bg-muted p-4 font-mono text-xs whitespace-pre-wrap">
                  {logs.length > 0 ? logs.join('\n') : 'No log lines available.'}
                </pre>
              </CardContent>
            </Card>
          )}

          {activeTab === 'metrics' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  {stats?.observedAt
                    ? `Last sampled: ${new Date(stats.observedAt).toLocaleString()}`
                    : 'Not sampled yet'}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant={autoPollMetrics ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setAutoPollMetrics((v) => !v)}
                  >
                    {autoPollMetrics ? 'Stop Polling (60s cap)' : 'Poll 10s'}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void loadStats()}>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Sample Now
                  </Button>
                </div>
              </div>

              {stats && stats.available === false ? (
                <Card>
                  <CardContent className="py-8 text-center text-sm text-muted-foreground">
                    {stats.unavailableReason ?? 'Metrics unavailable while container is stopped.'}
                  </CardContent>
                </Card>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>CPU Usage</CardDescription>
                    <CardTitle className="text-2xl">
                      {stats ? `${stats.stats.cpuPercent.toFixed(2)}%` : '—'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Limit: {app.limits.cpuMillicores}m
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Memory Usage</CardDescription>
                    <CardTitle className="text-2xl">
                      {stats ? formatBytes(stats.stats.memoryUsageBytes) : '—'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Limit: {app.limits.memoryMb} MiB
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Container Uptime</CardDescription>
                    <CardTitle className="text-2xl">
                      {stats?.uptimeSeconds !== null && stats?.uptimeSeconds !== undefined
                        ? `${stats.uptimeSeconds}s`
                        : '—'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    PIDs: {stats?.stats.pidsCurrent ?? 0}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Restart Count</CardDescription>
                    <CardTitle className="text-2xl">{stats?.restartCount ?? 0}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Health: {stats?.healthStatus ?? app.healthStatus}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {activeTab === 'env' && (
            <div className="space-y-4">
              {envDeployPending ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
                  <span>Environment variable changes require a new deployment to take effect.</span>
                  {canManage ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          await deployContainerVersion(activeWorkspace!.id, app.id, {
                            approvedImageKey: app.approvedImageKey,
                          });
                          setEnvDeployPending(false);
                        }, 'Redeployed with updated environment variables.')
                      }
                    >
                      Apply & Redeploy
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Environment Variables (Config v{app.configVersion ?? 1})
                  </CardTitle>
                  <CardDescription>
                    Bind plain values, encrypted secrets, or Secrets Manager references. Sensitive values are masked on read and never stored in browser storage.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {canManage ? (
                    <form onSubmit={handleAddEnv} className="flex flex-wrap items-center gap-2">
                      <Input
                        value={envKey}
                        onChange={(e) => setEnvKey(e.target.value)}
                        placeholder="VARIABLE_KEY"
                        className="max-w-[180px] font-mono"
                      />
                      <select
                        value={envSecretId}
                        onChange={(e) => setEnvSecretId(e.target.value)}
                        className="rounded-md border border-border bg-background px-2.5 py-2 text-xs"
                      >
                        <option value="">Inline value</option>
                        {workspaceSecrets.map((s) => (
                          <option key={s.id} value={s.id}>
                            Secret Ref: {s.name}
                          </option>
                        ))}
                      </select>
                      {!envSecretId ? (
                        <Input
                          type={envSecret ? 'password' : 'text'}
                          value={envValue}
                          onChange={(e) => setEnvValue(e.target.value)}
                          placeholder="Value"
                          className="max-w-xs"
                        />
                      ) : null}
                      {!envSecretId ? (
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={envSecret}
                            onChange={(e) => setEnvSecret(e.target.checked)}
                          />
                          Secret
                        </label>
                      ) : null}
                      <label className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={envRequired}
                          onChange={(e) => setEnvRequired(e.target.checked)}
                        />
                        Required
                      </label>
                      <Button type="submit" size="sm" disabled={busy || !envKey.trim()}>
                        Save Variable
                      </Button>
                    </form>
                  ) : null}

                  <div className="space-y-2">
                    {app.envVars.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No environment variables configured.</p>
                    ) : (
                      app.envVars.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold">{ev.key}</span>
                            <Badge variant={ev.isSecret ? 'warning' : 'secondary'}>
                              {ev.secretId ? 'SECRET REF (Masked)' : ev.isSecret ? 'SECRET (Masked)' : 'PLAIN'}
                            </Badge>
                            {ev.isRequired ? <Badge variant="default">REQUIRED</Badge> : null}
                            <span className="font-mono text-muted-foreground">{ev.value}</span>
                          </div>
                          {canManage ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void runAction(async () => {
                                  await deleteContainerEnvVar(activeWorkspace!.id, app.id, ev.key);
                                  setEnvDeployPending(true);
                                }, `Deleted ${ev.key}.`)
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </CardContent>
              </Card>

              {canManage ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Bulk Import (.env format)</CardTitle>
                    <CardDescription>Up to 50 KEY=VALUE lines per import.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleBulkImport} className="space-y-3">
                      <textarea
                        value={bulkText}
                        onChange={(e) => setBulkText(e.target.value)}
                        rows={4}
                        placeholder={'PORT=8080\nLOG_LEVEL=info'}
                        className="w-full rounded-md border border-border bg-background p-3 font-mono text-xs"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={bulkSecret}
                            onChange={(e) => setBulkSecret(e.target.checked)}
                          />
                          Encrypt imported values as secrets
                        </label>
                        <Button type="submit" size="sm" disabled={busy || !bulkText.trim()}>
                          Import Variables
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}

          {activeTab === 'runtime' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Runtime &amp; Health Configuration (Config v{app.configVersion ?? 1})
                </CardTitle>
                <CardDescription>
                  Configure internal port, HTTP health probes, startup timeout, and compute limits within authorized plan bounds.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveHealth} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1">
                      <Label>Container Port (1–65535)</Label>
                      <Input
                        type="number"
                        value={hcPort}
                        onChange={(e) => setHcPort(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>HTTP Health Path</Label>
                      <Input
                        value={hcPath}
                        onChange={(e) => setHcPath(e.target.value)}
                        placeholder="/health"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Startup Timeout (5–120s)</Label>
                      <Input
                        type="number"
                        min={5}
                        max={120}
                        value={startupTimeout}
                        onChange={(e) => setStartupTimeout(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>CPU Allocation (50–250 mCPU)</Label>
                      <Input
                        type="number"
                        min={50}
                        max={250}
                        value={cpuMillicores}
                        onChange={(e) => setCpuMillicores(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Memory Allocation (32–256 MiB)</Label>
                      <Input
                        type="number"
                        min={32}
                        max={256}
                        value={memoryMb}
                        onChange={(e) => setMemoryMb(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Probe Interval (5–300s)</Label>
                      <Input
                        type="number"
                        value={hcInterval}
                        onChange={(e) => setHcInterval(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Probe Timeout (1–30s)</Label>
                      <Input
                        type="number"
                        value={hcTimeout}
                        onChange={(e) => setHcTimeout(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Probe Retries (1–10)</Label>
                      <Input
                        type="number"
                        value={hcRetries}
                        onChange={(e) => setHcRetries(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Startup Grace (0–120s)</Label>
                      <Input
                        type="number"
                        value={hcGrace}
                        onChange={(e) => setHcGrace(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  {canManage ? (
                    <Button type="submit" disabled={busy}>
                      {busy ? 'Saving...' : 'Save Runtime Configuration'}
                    </Button>
                  ) : null}
                </form>
              </CardContent>
            </Card>
          )}

          {activeTab === 'runtime' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Scoped Service Connectivity</CardTitle>
                <CardDescription>
                  Bind authorized workspace cloud resources to inject scoped connection environment variables. Redeploy to apply binding changes.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canDelete ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!activeWorkspace || !app || !bindResourceId) return;
                      void runAction(async () => {
                        await bindContainerService(activeWorkspace.id, app.id, {
                          resourceId: bindResourceId,
                          envVarPrefix: bindPrefix.trim() || undefined,
                        });
                        setBindResourceId('');
                        setBindPrefix('');
                      }, 'Service resource bound. Redeploy to inject connection environment variables.');
                    }}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <div className="space-y-1">
                      <Label>Cloud Resource</Label>
                      <select
                        value={bindResourceId}
                        onChange={(e) => setBindResourceId(e.target.value)}
                        className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
                      >
                        <option value="">Select resource...</option>
                        {workspaceResources.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.type})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label>Env Prefix (optional)</Label>
                      <Input
                        value={bindPrefix}
                        onChange={(e) => setBindPrefix(e.target.value)}
                        placeholder="DEVCLOUD_DB"
                        className="max-w-[160px] font-mono"
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={busy || !bindResourceId}>
                      Bind Service
                    </Button>
                  </form>
                ) : null}

                <div className="space-y-2">
                  {!app.serviceBindings || app.serviceBindings.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No service bindings configured.</p>
                  ) : (
                    app.serviceBindings.map((b) => (
                      <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">{b.envVarPrefix}_*</span>
                          <Badge variant="secondary">{b.resourceType}</Badge>
                          <Badge variant={badgeVariant(b.status)}>{b.status}</Badge>
                        </div>
                        {canDelete ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                () => unbindContainerService(activeWorkspace!.id, app.id, b.id),
                                'Service binding removed. Redeploy to apply.',
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {activeTab === 'storage' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Persistent Application Storage</CardTitle>
                <CardDescription>
                  Managed persistent volumes for trusted applications. Data persists across restarts and compatible redeployments. Local driver tracks logical workspace quota; hard block-level quota enforcement requires dedicated block storage in production.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canDelete ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!activeWorkspace || !app || !volName.trim()) return;
                      void runAction(async () => {
                        await createContainerVolume(activeWorkspace.id, app.id, {
                          name: volName.trim(),
                          mountPath: volMountPath.trim() || '/data',
                          sizeMb: volSizeMb,
                        });
                        setVolName('');
                      }, 'Persistent volume created and attached. Redeploy to mount in container.');
                    }}
                    className="grid gap-3 sm:grid-cols-4 items-end"
                  >
                    <div className="space-y-1">
                      <Label>Volume Name</Label>
                      <Input
                        value={volName}
                        onChange={(e) => setVolName(e.target.value)}
                        placeholder="app-data"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Mount Path</Label>
                      <Input
                        value={volMountPath}
                        onChange={(e) => setVolMountPath(e.target.value)}
                        placeholder="/data"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Capacity (16–256 MiB)</Label>
                      <Input
                        type="number"
                        min={16}
                        max={256}
                        value={volSizeMb}
                        onChange={(e) => setVolSizeMb(Number(e.target.value))}
                      />
                    </div>
                    <Button type="submit" disabled={busy || !volName.trim()}>
                      Create &amp; Attach Volume
                    </Button>
                  </form>
                ) : null}

                <div className="space-y-2">
                  {volumes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No persistent volumes attached to this application.</p>
                  ) : (
                    volumes.map((v) => (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold">{v.name}</span>
                            <Badge variant={badgeVariant(v.status)}>{v.status}</Badge>
                            <span className="font-mono text-muted-foreground">{v.mountPath}</span>
                          </div>
                          <p className="text-muted-foreground">
                            Usage: {formatBytes(v.usageBytes)} / {v.sizeMb} MiB allocated
                          </p>
                        </div>
                        {canDelete ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {v.status === 'ATTACHED' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    () => detachContainerVolume(activeWorkspace!.id, app.id, v.id),
                                    `Detached volume ${v.name}. Redeploy to apply.`,
                                  )
                                }
                              >
                                Detach
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    () => attachContainerVolume(activeWorkspace!.id, app.id, v.id, v.mountPath),
                                    `Attached volume ${v.name}. Redeploy to apply.`,
                                  )
                                }
                              >
                                Attach
                              </Button>
                            )}
                            <Input
                              value={confirmVolDelete[v.id] ?? ''}
                              onChange={(e) =>
                                setConfirmVolDelete((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              placeholder={`Type "${v.name}"`}
                              className="max-w-[140px]"
                            />
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={busy || (confirmVolDelete[v.id] ?? '').trim() !== v.name}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    deleteContainerVolume(
                                      activeWorkspace!.id,
                                      app.id,
                                      v.id,
                                      confirmVolDelete[v.id] ?? '',
                                    ),
                                  `Deleted volume ${v.name}.`,
                                )
                              }
                            >
                              Delete
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {activeTab === 'domains' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Application Domains &amp; Routing</CardTitle>
                <CardDescription>{app.hostingEndpoints.httpsNotice}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canDelete ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!activeWorkspace || !app || !customHostname.trim()) return;
                      void runAction(async () => {
                        await addCustomDomain(activeWorkspace.id, app.id, customHostname.trim());
                        setCustomHostname('');
                      }, 'Custom domain added. Verify ownership token below to activate routing.');
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <Input
                      value={customHostname}
                      onChange={(e) => setCustomHostname(e.target.value)}
                      placeholder="api.example.devcloud.test"
                      className="max-w-sm font-mono"
                    />
                    <Button type="submit" size="sm" disabled={busy || !customHostname.trim()}>
                      Add Custom Domain
                    </Button>
                  </form>
                ) : null}

                <div className="space-y-2">
                  {app.domains.map((dom) => (
                    <div
                      key={dom.id}
                      className="space-y-2 rounded-lg border border-border p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-medium">{dom.hostname}</span>
                        <div className="flex flex-wrap items-center gap-2">
                          {dom.isPrimary ? <Badge variant="success">Primary</Badge> : null}
                          {dom.isCustom ? <Badge variant="secondary">Custom</Badge> : null}
                          {dom.certificateStatus ? (
                            <Badge variant={dom.certificateStatus === 'LOCAL_SELF_SIGNED' ? 'success' : 'secondary'}>
                              TLS: {dom.certificateStatus}
                            </Badge>
                          ) : null}
                          <Badge variant={badgeVariant(dom.status)}>{dom.status}</Badge>
                          {(dom.isPrimary || dom.verifiedAt) && canDelete ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () => renewDomainCertificate(activeWorkspace!.id, app.id, dom.id),
                                  `Certificate status refreshed for ${dom.hostname}.`,
                                )
                              }
                            >
                              Renew Cert
                            </Button>
                          ) : null}
                          {!dom.isPrimary && canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () => removeCustomDomain(activeWorkspace!.id, app.id, dom.id),
                                  `Removed domain ${dom.hostname}.`,
                                )
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      {dom.isCustom && !dom.verifiedAt && dom.verificationToken && canDelete ? (
                        <div className="flex flex-wrap items-center gap-2 rounded bg-muted/40 p-2">
                          <span className="text-muted-foreground">
                            Verification TXT token: <code className="font-mono">{dom.verificationToken}</code>
                          </span>
                          <Input
                            value={verifyTokens[dom.id] ?? ''}
                            onChange={(e) =>
                              setVerifyTokens((prev) => ({ ...prev, [dom.id]: e.target.value }))
                            }
                            placeholder="Paste verification token"
                            className="max-w-xs font-mono"
                          />
                          <Button
                            size="sm"
                            disabled={busy || !(verifyTokens[dom.id] ?? '').trim()}
                            onClick={() =>
                              void runAction(
                                () =>
                                  verifyCustomDomain(
                                    activeWorkspace!.id,
                                    app.id,
                                    dom.id,
                                    verifyTokens[dom.id] ?? '',
                                  ),
                                `Verified and activated ${dom.hostname}.`,
                              )
                            }
                          >
                            Verify Ownership
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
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
                  Deleting this container application removes its managed containers and ingress routes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {canDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={confirmDeleteName}
                      onChange={(e) => setConfirmDeleteName(e.target.value)}
                      placeholder={app.name}
                      className="max-w-xs"
                    />
                    <Button
                      variant="destructive"
                      disabled={busy || confirmDeleteName.trim() !== app.name}
                      onClick={() =>
                        void runAction(async () => {
                          await deleteContainerApp(activeWorkspace!.id, app.id, confirmDeleteName.trim());
                          router.push('/dashboard/containers');
                        }, 'Container deleted.')
                      }
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" />
                      Delete Container App
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Only workspace OWNER/ADMIN can delete apps.</p>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
