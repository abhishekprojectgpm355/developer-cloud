'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  ListOrdered,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  cancelQueueBacklog,
  cancelQueueJob,
  deleteQueue,
  enqueueQueueJob,
  getQueue,
  listQueueJobs,
  pauseQueue,
  resumeQueue,
  retryQueueJob,
  type MessageQueueItem,
  type QueueJobItem,
} from '@/lib/async-services-client';

type QueueTab = 'overview' | 'jobs' | 'failed' | 'consumers' | 'metrics' | 'integration' | 'settings';

export default function QueueDetailPage() {
  const params = useParams<{ queueId: string }>();
  const router = useRouter();
  const queueId = params?.queueId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [queue, setQueue] = React.useState<MessageQueueItem | null>(null);
  const [jobs, setJobs] = React.useState<QueueJobItem[]>([]);
  const [statusFilter, setStatusFilter] = React.useState('ALL');
  const [nameFilter, setNameFilter] = React.useState('');
  const [confirmBacklogCancel, setConfirmBacklogCancel] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<QueueTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [jobName, setJobName] = React.useState('generate-report');
  const [jobPayload, setJobPayload] = React.useState('{"project":"studenthub"}');
  const [delaySeconds, setDelaySeconds] = React.useState(0);
  const [confirmDelete, setConfirmDelete] = React.useState('');

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canDelete = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !queueId) return;
    setLoading(true);
    try {
      const effectiveStatus = activeTab === 'failed' ? 'FAILED' : statusFilter;
      const [q, jobRes] = await Promise.all([
        getQueue(activeWorkspace.id, queueId),
        listQueueJobs(activeWorkspace.id, queueId, effectiveStatus, 1, nameFilter),
      ]);
      setQueue(q);
      setJobs(jobRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load queue');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, queueId, statusFilter, nameFilter, activeTab]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCancelBacklog() {
    if (!activeWorkspace || !queue || !confirmBacklogCancel) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targetStatus =
        statusFilter === 'WAITING' || statusFilter === 'DELAYED' || statusFilter === 'FAILED'
          ? statusFilter
          : undefined;
      const res = await cancelQueueBacklog(activeWorkspace.id, queue.id, {
        name: nameFilter.trim() || undefined,
        status: targetStatus,
        confirm: true,
        reason: 'Cancelled via dashboard backlog management',
      });
      setConfirmBacklogCancel(false);
      setNotice(`Cancelled ${res.cancelledCount} matching backlog job(s).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backlog cancellation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnqueue(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !queue) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = JSON.parse(jobPayload);
      await enqueueQueueJob(activeWorkspace.id, queue.id, {
        name: jobName.trim(),
        payload,
        delaySeconds,
      });
      setNotice('Job enqueued.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enqueue failed');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: QueueTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: ListOrdered },
    { id: 'jobs', label: 'Jobs', icon: ListOrdered },
    { id: 'failed', label: `Failed (${queue?.counts.failed ?? 0})`, icon: AlertCircle },
    { id: 'consumers', label: 'Consumers', icon: Users },
    { id: 'metrics', label: 'Metrics', icon: Activity },
    { id: 'integration', label: 'SDK & API', icon: Code2 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link href="/dashboard/queues" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Message Queues
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">{queue?.name ?? 'Queue Studio'}</h1>
            {queue ? <Badge variant={queue.status === 'READY' ? 'success' : 'secondary'}>{queue.status}</Badge> : null}
            {queue?.isPaused ? <Badge variant="warning">PAUSED</Badge> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            At-least-once delivery via PostgreSQL transactional leasing. Customer jobs execute in your application worker, never inside the control plane.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading || busy}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {canManage && queue ? (
            queue.isPaused ? (
              <Button size="sm" onClick={async () => { await resumeQueue(activeWorkspace!.id, queue.id); setNotice('Queue resumed.'); await loadAll(); }}>
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Resume
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={async () => { await pauseQueue(activeWorkspace!.id, queue.id); setNotice('Queue paused.'); await loadAll(); }}>
                <Pause className="mr-1.5 h-3.5 w-3.5" />
                Pause
              </Button>
            )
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

      {queue ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            {tabs.map((t) => {
              const Icon = t.icon;
              return (
                <Button key={t.id} variant={activeTab === t.id ? 'default' : 'ghost'} size="sm" onClick={() => setActiveTab(t.id)}>
                  <Icon className="mr-1.5 h-3.5 w-3.5" />
                  {t.label}
                </Button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Card><CardHeader className="pb-2"><CardDescription>Waiting</CardDescription><CardTitle className="text-2xl">{queue.counts.waiting}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Delayed</CardDescription><CardTitle className="text-2xl">{queue.counts.delayed}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Active (Leased)</CardDescription><CardTitle className="text-2xl">{queue.counts.active}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Completed</CardDescription><CardTitle className="text-2xl">{queue.counts.completed}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Failed</CardDescription><CardTitle className="text-2xl">{queue.counts.failed}</CardTitle></CardHeader></Card>
            </div>
          )}

          {(activeTab === 'jobs' || activeTab === 'failed') && (
            <div className="space-y-4">
              {activeTab === 'jobs' && canManage ? (
                <Card>
                  <CardHeader><CardTitle className="text-base">Enqueue Job</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={handleEnqueue} className="grid gap-3 sm:grid-cols-4">
                      <Input value={jobName} onChange={(e) => setJobName(e.target.value)} placeholder="Job name" required />
                      <Input value={jobPayload} onChange={(e) => setJobPayload(e.target.value)} placeholder='{"key":"value"}' required />
                      <Input type="number" value={delaySeconds} onChange={(e) => setDelaySeconds(Number(e.target.value))} placeholder="Delay (s)" />
                      <Button type="submit" disabled={busy}>Enqueue</Button>
                    </form>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-4">
                  <CardTitle className="text-base">{activeTab === 'failed' ? 'Failed Jobs' : 'Job Browser'}</CardTitle>
                  {activeTab === 'jobs' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={nameFilter}
                        onChange={(e) => setNameFilter(e.target.value)}
                        placeholder="Filter by job name..."
                        className="h-9 w-48 text-xs"
                      />
                      <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-xs">
                        <option value="ALL">All Statuses</option>
                        <option value="WAITING">WAITING</option>
                        <option value="DELAYED">DELAYED</option>
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="COMPLETED">COMPLETED</option>
                        <option value="FAILED">FAILED</option>
                      </select>
                      {canManage ? (
                        <div className="flex items-center gap-2 rounded-md border border-border px-2 py-1">
                          <label className="flex items-center gap-1 text-xs text-muted-foreground">
                            <input
                              type="checkbox"
                              checked={confirmBacklogCancel}
                              onChange={(e) => setConfirmBacklogCancel(e.target.checked)}
                            />
                            Confirm cancel
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || !confirmBacklogCancel}
                            onClick={handleCancelBacklog}
                          >
                            Cancel Matching Backlog
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-2">
                  {jobs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No jobs found.</p>
                  ) : (
                    jobs.map((job) => (
                      <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold">{job.name}</span>
                            <Badge variant={job.status === 'COMPLETED' ? 'success' : job.status === 'FAILED' ? 'warning' : 'secondary'}>{job.status}</Badge>
                            <span className="text-muted-foreground">Attempts: {job.attempts}/{job.maxAttempts}</span>
                          </div>
                          {job.errorMessage ? <p className="text-destructive">{job.errorCode}: {job.errorMessage}</p> : null}
                          <div className="text-muted-foreground">
                            Created {new Date(job.createdAt).toLocaleString()} {job.durationMs ? `• ${job.durationMs}ms` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {canManage && job.status === 'FAILED' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={async () => {
                                await retryQueueJob(activeWorkspace!.id, queue.id, job.id);
                                setNotice(`Retried job ${job.id}.`);
                                await loadAll();
                              }}
                            >
                              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                              Retry
                            </Button>
                          ) : null}
                          {canManage && (job.status === 'WAITING' || job.status === 'DELAYED') ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                await cancelQueueJob(activeWorkspace!.id, queue.id, job.id);
                                setNotice(`Cancelled job ${job.id}.`);
                                await loadAll();
                              }}
                            >
                              Cancel
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'consumers' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Active Leases & Consumer Protocol</CardTitle>
                <CardDescription>Consumers claim jobs with a bounded lease ({queue.defaultLeaseSeconds}s default) and must pass leaseToken to acknowledge or fail.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {jobs.filter((j) => j.status === 'ACTIVE').length === 0 ? (
                  <p className="text-muted-foreground">No active leased jobs right now.</p>
                ) : (
                  jobs.filter((j) => j.status === 'ACTIVE').map((j) => (
                    <div key={j.id} className="rounded border border-border p-3 font-mono">
                      Job {j.id} • Consumer: {j.leaseOwner} • Expires: {j.leaseExpiresAt ? new Date(j.leaseExpiresAt).toLocaleString() : '—'}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'metrics' && (
            <Card>
              <CardHeader><CardTitle className="text-base">Queue Depth & Limits</CardTitle></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
                <div>Max Depth: {queue.maxDepth}</div>
                <div>Max Payload: {queue.maxPayloadBytes} B</div>
                <div>Default Backoff: {queue.defaultBackoffMs} ms</div>
              </CardContent>
            </Card>
          )}

          {activeTab === 'integration' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Worker Integration Guide</CardTitle>
                <CardDescription>Requires <span className="font-mono">queues:read</span> / <span className="font-mono">queues:write</span> API key scopes.</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded bg-muted p-4 text-xs font-mono">
{`const { claimed, job } = await client.queues.claim('${queue.id}', { consumerId: 'worker-1', leaseSeconds: 30 });
if (claimed && job) {
  await client.queues.ack('${queue.id}', job.id, job.leaseToken, { ok: true });
}`}
                </pre>
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && canDelete && (
            <Card className="border-destructive/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-destructive"><ShieldAlert className="h-4 w-4" />Danger Zone</CardTitle>
                <CardDescription>Deleting this queue removes all queued and historical jobs.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Input value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={queue.name} className="max-w-xs" />
                <Button
                  variant="destructive"
                  disabled={busy || confirmDelete.trim() !== queue.name}
                  onClick={async () => {
                    await deleteQueue(activeWorkspace!.id, queue.id, confirmDelete.trim());
                    router.push('/dashboard/queues');
                  }}
                >
                  Delete Queue
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}
