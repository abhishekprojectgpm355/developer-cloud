'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  PackageCheck,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { gitCicdClient, type PipelineDefinitionItem } from '@/lib/git-cicd-client';
import { formatStatusLabel } from '@/lib/format-labels';

function statusVariant(status: string): 'default' | 'success' | 'warning' | 'secondary' {
  if (status === 'SUCCEEDED' || status === 'APPROVED') return 'success';
  if (status === 'FAILED' || status === 'BLOCKED' || status === 'REJECTED') return 'warning';
  if (status === 'RUNNING' || status === 'QUEUED' || status === 'PENDING') return 'default';
  return 'secondary';
}

export default function PipelineDetailPage() {
  const params = useParams<{ pipelineId: string }>();
  const { activeWorkspace } = useDashboardUser();
  const [pipeline, setPipeline] = React.useState<PipelineDefinitionItem | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canApprove = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadDetail = React.useCallback(async () => {
    if (!activeWorkspace || !params?.pipelineId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await gitCicdClient.getPipelineDetail(activeWorkspace.id, params.pipelineId);
      setPipeline(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pipeline');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, params?.pipelineId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleTrigger = async () => {
    if (!activeWorkspace || !pipeline) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await gitCicdClient.triggerRun(activeWorkspace.id, pipeline.id, {});
      setNotice(`Triggered Run #${res.run.runNumber} (${res.run.status}).`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger pipeline');
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (runId: string, approvalId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (!activeWorkspace) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await gitCicdClient.approveDeployment(activeWorkspace.id, runId, approvalId, {
        decision,
        reason: decision === 'APPROVED' ? 'Approved via Developer Cloud Console' : 'Rejected via Console',
      });
      setNotice(`Deployment ${decision.toLowerCase()} — Run #${updated.runNumber} is ${updated.status}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit approval decision');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/pipelines"
            className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{pipeline?.name ?? 'Pipeline'}</h1>
            <p className="text-xs text-muted-foreground">
              App: {pipeline?.application?.name} • Env: {pipeline?.environment?.name} • Runner: {pipeline?.runnerType ? formatStatusLabel(pipeline.runnerType) : '—'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDetail()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => void handleTrigger()} disabled={busy || !pipeline}>
            <Play className="mr-1.5 h-4 w-4" />
            Trigger Run
          </Button>
        </div>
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

      <div className="space-y-4">
        {(pipeline?.runs ?? []).map((run) => {
          const pendingApproval = run.approvals?.find((a) => a.status === 'PENDING');
          const artifact = run.artifacts?.[0];
          return (
            <Card key={run.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2">
                      Run #{run.runNumber}
                      <Badge variant={statusVariant(run.status)}>{formatStatusLabel(run.status)}</Badge>
                    </CardTitle>
                    <CardDescription className="font-mono text-xs mt-1">
                      Branch: {run.branch} • Commit: {run.commitSha.slice(0, 12)} • Trigger: {run.triggerSource}
                    </CardDescription>
                  </div>
                  {run.deployedUrl && (
                    <a
                      href={run.deployedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
                    >
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      Live Site (v{run.deployedVersion})
                    </a>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {run.errorMessage && (
                  <div className="rounded border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive space-y-1">
                    {run.errorCode === 'UNTRUSTED_SOURCE_MODIFIED' && (
                      <p className="font-medium">
                        This Local Preview supports approved template builds only. Arbitrary source modifications cannot be built.
                      </p>
                    )}
                    <p className="font-mono opacity-90">
                      {run.errorCode ? `[${run.errorCode}] ` : ''}
                      {run.errorMessage}
                    </p>
                  </div>
                )}

                <div className="grid gap-2 md:grid-cols-2">
                  {(run.stages ?? []).map((st) => (
                    <div key={st.id} className="rounded-md border p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {st.stageOrder}. {st.label}
                        </span>
                        <Badge variant={statusVariant(st.status)}>{formatStatusLabel(st.status)}</Badge>
                      </div>
                      {st.logOutput && (
                        <p className="text-muted-foreground font-mono break-all">{st.logOutput}</p>
                      )}
                    </div>
                  ))}
                </div>

                {artifact && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-3 text-xs">
                    <div className="flex items-center gap-2">
                      <PackageCheck className="h-4 w-4 text-primary" />
                      <span className="font-medium">Artifact ZIP</span>
                      <span className="font-mono text-muted-foreground">
                        SHA-256: {artifact.sha256.slice(0, 20)}...
                      </span>
                    </div>
                    <span className="text-muted-foreground">
                      {artifact.fileCount} files • {artifact.sizeBytes} bytes • commit {artifact.commitSha.slice(0, 10)}
                    </span>
                  </div>
                )}

                {pendingApproval && canApprove && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                    <div className="flex items-center gap-2 text-sm">
                      <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <span>Production deployment approval required before Static Hosting release.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => void handleDecision(run.id, pendingApproval.id, 'APPROVED')}
                        disabled={busy}
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                        Approve & Deploy
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void handleDecision(run.id, pendingApproval.id, 'REJECTED')}
                        disabled={busy}
                      >
                        <XCircle className="mr-1.5 h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
