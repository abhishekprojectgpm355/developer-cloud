'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  deleteSchedule,
  disableSchedule,
  enableSchedule,
  getSchedule,
  runScheduleNow,
  type ScheduledJobItem,
} from '@/lib/async-services-client';

type ScheduleTab = 'overview' | 'history' | 'settings';

export default function ScheduleDetailPage() {
  const params = useParams<{ scheduleId: string }>();
  const router = useRouter();
  const scheduleId = params?.scheduleId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [sched, setSched] = React.useState<ScheduledJobItem | null>(null);
  const [activeTab, setActiveTab] = React.useState<ScheduleTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState('');

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canDelete = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !scheduleId) return;
    setLoading(true);
    try {
      const detail = await getSchedule(activeWorkspace.id, scheduleId);
      setSched(detail);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedule');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, scheduleId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const tabs: Array<{ id: ScheduleTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Clock },
    { id: 'history', label: `Execution History (${sched?.runs?.length ?? 0})`, icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link href="/dashboard/schedules" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Scheduled Jobs
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">{sched?.name ?? 'Scheduled Job'}</h1>
            {sched ? (
              <Badge variant={sched.enabled ? 'success' : 'secondary'}>
                {sched.enabled ? 'ENABLED' : 'DISABLED'}
              </Badge>
            ) : null}
          </div>
          {sched ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{sched.cronExpression}</span> ({sched.timezone}) • {sched.timezoneNote}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading || busy}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {canManage && sched ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !sched.targetQueueId}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await runScheduleNow(activeWorkspace!.id, sched.id);
                    setNotice(`Triggered immediately; enqueued job ${res.jobId}.`);
                    await loadAll();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Run now failed');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Zap className="mr-1.5 h-3.5 w-3.5" />
                Run Now
              </Button>
              {sched.enabled ? (
                <Button variant="outline" size="sm" onClick={async () => { await disableSchedule(activeWorkspace!.id, sched.id); setNotice('Schedule disabled.'); await loadAll(); }}>
                  <Pause className="mr-1.5 h-3.5 w-3.5" />
                  Disable
                </Button>
              ) : (
                <Button size="sm" onClick={async () => { await enableSchedule(activeWorkspace!.id, sched.id); setNotice('Schedule enabled.'); await loadAll(); }}>
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  Enable
                </Button>
              )}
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

      {sched ? (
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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card><CardHeader className="pb-2"><CardDescription>Next Run</CardDescription><CardTitle className="text-sm">{sched.nextRunAt ? new Date(sched.nextRunAt).toLocaleString() : '—'}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Last Run</CardDescription><CardTitle className="text-sm">{sched.lastRunAt ? new Date(sched.lastRunAt).toLocaleString() : 'Never'}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Target Queue</CardDescription><CardTitle className="truncate text-sm">{(sched as { targetQueueName?: string | null }).targetQueueName ?? sched.targetQueueId ?? 'Unbound'}</CardTitle>{sched.targetQueueId ? <p className="truncate font-mono text-[11px] text-muted-foreground">{sched.targetQueueId}</p> : null}</CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Policies</CardDescription><CardTitle className="text-sm">Overlap: {sched.overlapPolicy} • Missed: {sched.missedPolicy}</CardTitle></CardHeader></Card>
            </div>
          )}

          {activeTab === 'history' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Execution History</CardTitle>
                <CardDescription>Each occurrence has a unique durable occurrenceKey preventing duplicate execution across worker restarts.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {!sched.runs?.length ? (
                  <p className="text-sm text-muted-foreground">No executions recorded yet.</p>
                ) : (
                  sched.runs.map((run) => (
                    <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-mono font-semibold">{run.occurrenceKey}</div>
                        <div className="text-muted-foreground">
                          Triggered by {run.triggeredBy} • {new Date(run.startedAt).toLocaleString()}
                          {run.targetQueueJobId ? ` • Enqueued Job: ${run.targetQueueJobId}` : ''}
                        </div>
                        {run.errorMessage ? <p className="text-destructive">{run.errorMessage}</p> : null}
                      </div>
                      <Badge variant={run.status === 'SUCCEEDED' ? 'success' : 'warning'}>{run.status}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && canDelete && (
            <Card className="border-destructive/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-destructive"><ShieldAlert className="h-4 w-4" />Danger Zone</CardTitle>
                <CardDescription>Deleting this schedule stops future triggers and removes its execution history.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Input value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={sched.name} className="max-w-xs" />
                <Button
                  variant="destructive"
                  disabled={busy || confirmDelete.trim() !== sched.name}
                  onClick={async () => {
                    await deleteSchedule(activeWorkspace!.id, sched.id, confirmDelete.trim());
                    router.push('/dashboard/schedules');
                  }}
                >
                  Delete Schedule
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}
