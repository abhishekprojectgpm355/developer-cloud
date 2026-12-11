'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Clock, Plus, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createSchedule,
  listQueues,
  listSchedulePresets,
  listSchedules,
  type MessageQueueItem,
  type ScheduledJobItem,
} from '@/lib/async-services-client';
import { getProject, listProjects, type EnvironmentItem, type ProjectSummary } from '@/lib/workspace-client';

export default function SchedulesListPage() {
  const { activeWorkspace } = useDashboardUser();
  const [items, setItems] = React.useState<ScheduledJobItem[]>([]);
  const [queues, setQueues] = React.useState<MessageQueueItem[]>([]);
  const [presets, setPresets] = React.useState<Array<{ key: string; cronExpression: string }>>([]);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);

  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');
  const [name, setName] = React.useState('');
  const [cronExpression, setCronExpression] = React.useState('*/5 * * * *');
  const [timezone, setTimezone] = React.useState('UTC');
  const [targetQueueId, setTargetQueueId] = React.useState('');
  const [targetJobName, setTargetJobName] = React.useState('scheduled-task');

  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canCreate =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const [list, qs, ps, projs] = await Promise.all([
        listSchedules(activeWorkspace.id),
        listQueues(activeWorkspace.id),
        listSchedulePresets(activeWorkspace.id),
        listProjects(activeWorkspace.id),
      ]);
      setItems(list);
      setQueues(qs);
      setPresets(ps);
      setProjects(projs);
      if (projs[0] && !projectId) setProjectId(projs[0].id);
      if (qs[0] && !targetQueueId) setTargetQueueId(qs[0].id);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduled jobs');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, projectId, targetQueueId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (!activeWorkspace || !projectId) return;
    void getProject(activeWorkspace.id, projectId).then((d) => {
      setEnvironments(d.environments);
      if (d.environments[0]) setEnvironmentId(d.environments[0].id);
    });
  }, [activeWorkspace, projectId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !projectId || !environmentId || !name.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createSchedule(activeWorkspace.id, {
        projectId,
        environmentId,
        name: name.trim(),
        cronExpression,
        timezone,
        targetQueueId: targetQueueId || undefined,
        targetJobName,
      });
      setName('');
      setNotice('Scheduled job provisioning queued.');
      setTimeout(() => void loadAll(), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create schedule');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Scheduled Jobs</h1>
          <p className="text-sm text-muted-foreground">
            Durable cron schedules with unique occurrence deduplication delivering jobs to authorized Message Queues.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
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

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4" />
              Create Scheduled Job
            </CardTitle>
            <CardDescription>
              Only authorized Message Queue targets are enabled; arbitrary scripts and unrestricted webhooks are disabled.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Schedule Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Nightly Digest" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Interval Preset</Label>
                <select
                  onChange={(e) => {
                    if (e.target.value) setCronExpression(e.target.value);
                  }}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="">Custom cron</option>
                  {presets.map((p) => (
                    <option key={p.key} value={p.cronExpression}>
                      {p.key} ({p.cronExpression})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Cron Expression (UTC/IANA)</Label>
                <Input value={cronExpression} onChange={(e) => setCronExpression(e.target.value)} className="font-mono" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Timezone</Label>
                <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="UTC" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Target Message Queue</Label>
                <select
                  value={targetQueueId}
                  onChange={(e) => setTargetQueueId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="">Select queue later</option>
                  {queues.filter((q) => q.status === 'READY').map((q) => (
                    <option key={q.id} value={q.id}>{q.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Target Job Name</Label>
                <Input value={targetJobName} onChange={(e) => setTargetJobName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Project</Label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Environment</Label>
                <select
                  value={environmentId}
                  onChange={(e) => setEnvironmentId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  {environments.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={busy || !name.trim()} className="w-full">
                  {busy ? 'Creating...' : 'Create Schedule'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <Card key={item.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Clock className="h-4 w-4 text-primary" />
                  <Link href={`/dashboard/schedules/${item.id}`} className="hover:underline">
                    {item.name}
                  </Link>
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  <Badge variant={item.enabled ? 'success' : 'secondary'}>
                    {item.enabled ? 'ENABLED' : 'DISABLED'}
                  </Badge>
                </div>
              </div>
              <CardDescription className="font-mono text-xs">
                {item.cronExpression} ({item.timezone})
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Next: {item.nextRunAt ? new Date(item.nextRunAt).toLocaleString() : '—'}
              </span>
              <Link href={`/dashboard/schedules/${item.id}`}>
                <Button variant="outline" size="sm" type="button">Open Studio</Button>
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
