'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Play,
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
import { listApplications, type ApplicationItem } from '@/lib/applications-client';
import { gitCicdClient, type PipelineDefinitionItem } from '@/lib/git-cicd-client';
import { formatStatusLabel } from '@/lib/format-labels';

function statusVariant(status: string): 'default' | 'success' | 'warning' | 'secondary' {
  if (status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED' || status === 'BLOCKED') return 'warning';
  if (status === 'RUNNING' || status === 'QUEUED') return 'default';
  return 'secondary';
}

export default function PipelinesPage() {
  const { activeWorkspace } = useDashboardUser();
  const [pipelines, setPipelines] = React.useState<PipelineDefinitionItem[]>([]);
  const [applications, setApplications] = React.useState<ApplicationItem[]>([]);
  const [runnerStatus, setRunnerStatus] = React.useState<{
    activeRunner: string;
    woodpeckerEnabled: boolean;
    arbitraryBuildsEnabled: boolean;
  } | null>(null);

  const [applicationId, setApplicationId] = React.useState('');
  const [name, setName] = React.useState('portfolio-release');
  const [requireApproval, setRequireApproval] = React.useState(true);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canWrite =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [pipeRes, appRes] = await Promise.all([
        gitCicdClient.listPipelines(activeWorkspace.id),
        listApplications(activeWorkspace.id),
      ]);
      setPipelines(pipeRes.pipelines);
      setRunnerStatus(pipeRes.runnerStatus);
      const appList = Array.isArray(appRes) ? appRes : [];
      setApplications(appList);
      if (appList.length > 0 && !applicationId) {
        setApplicationId(appList[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pipelines');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, applicationId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !applicationId || !name.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await gitCicdClient.createPipeline(activeWorkspace.id, {
        applicationId,
        name: name.trim(),
        triggerBranch: 'main',
        requireApproval,
      });
      setNotice(`Created pipeline "${created.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pipeline');
    } finally {
      setBusy(false);
    }
  };

  const handleTrigger = async (pipelineId: string) => {
    if (!activeWorkspace) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await gitCicdClient.triggerRun(activeWorkspace.id, pipelineId, {});
      setNotice(`Triggered run #${res.run.runNumber} (${res.run.status}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger run');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CI/CD Pipelines</h1>
          <p className="text-sm text-muted-foreground">
            Platform-maintained build & deployment pipelines with SHA-256 artifact verification and production approvals.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {runnerStatus && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Build Runner: Approved Template Build
            </CardTitle>
            <CardDescription>
              Builds use approved source templates.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Badge variant="default">Approved Template Build: Active</Badge>
            <Badge variant="secondary">Arbitrary Source Builds: Disabled</Badge>
          </CardContent>
        </Card>
      )}

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create CI/CD Pipeline</CardTitle>
            <CardDescription>
              Define a pipeline for an application bound to a managed Git repository.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-3 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="pipe-app">Application</Label>
                <select
                  id="pipe-app"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={applicationId}
                  onChange={(e) => setApplicationId(e.target.value)}
                >
                  <option value="">Select application...</option>
                  {applications.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.slug})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pipe-name">Pipeline Name</Label>
                <Input
                  id="pipe-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                  />
                  Require Approval
                </label>
                <Button type="submit" disabled={busy || !applicationId || !name.trim()}>
                  <Plus className="mr-2 h-4 w-4" />
                  Create Pipeline
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Configured Pipelines ({pipelines.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading pipelines...</p>
          ) : pipelines.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pipelines configured yet.</p>
          ) : (
            <div className="divide-y">
              {pipelines.map((p) => {
                const latestRun = p.runs[0];
                return (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/dashboard/pipelines/${p.id}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {p.name}
                        </Link>
                        <Badge variant="secondary">{p.environment?.name ?? 'env'}</Badge>
                        {p.requireApproval && <Badge variant="secondary">Approval Gate</Badge>}
                        {latestRun && (
                          <Badge variant={statusVariant(latestRun.status)}>
                            Run #{latestRun.runNumber}: {formatStatusLabel(latestRun.status)}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        App: {p.application?.name ?? p.applicationId} • Branch: {p.triggerBranch} • Runner: {p.runnerType === 'TRUSTED_FIXTURE_PIPELINE' ? 'Approved Template Build' : formatStatusLabel(p.runnerType)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canWrite && (
                        <Button
                          size="sm"
                          onClick={() => void handleTrigger(p.id)}
                          disabled={busy}
                        >
                          <Play className="mr-1.5 h-3.5 w-3.5" />
                          Trigger Run
                        </Button>
                      )}
                      <Link
                        href={`/dashboard/pipelines/${p.id}`}
                        className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
                      >
                        View Runs
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
