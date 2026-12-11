'use client';

import * as React from 'react';
import { Activity, AlertCircle, Info, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getWorkspaceUsage, type WorkspaceUsageResponse } from '@/lib/resource-client';
import { getUsageDetails, type UsageDetailsResponse } from '@/lib/billing-client';

function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full transition-all ${
          pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-amber-500' : 'bg-primary'
        }`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export default function UsagePage() {
  const { activeWorkspace } = useDashboardUser();
  const [usage, setUsage] = React.useState<WorkspaceUsageResponse | null>(null);
  const [details, setDetails] = React.useState<UsageDetailsResponse | null>(null);
  const [period, setPeriod] = React.useState(() => {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadUsage = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const [data, detailData] = await Promise.all([
        getWorkspaceUsage(activeWorkspace.id),
        getUsageDetails(activeWorkspace.id, period).catch(() => null),
      ]);
      setUsage(data);
      setDetails(detailData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load usage & quotas');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, period]);

  React.useEffect(() => {
    setLoading(true);
    void loadUsage();
  }, [loadUsage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Usage & Quotas</h1>
            <Badge variant="default">FREE Tier</Badge>
            <Badge variant="secondary">Reserved Allocations</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Workspace free-tier quota limits and reserved resource allocations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="month"
            aria-label="Billing period"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          />
          <Button variant="outline" size="sm" onClick={() => void loadUsage()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {usage ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <Info className="h-4 w-4 shrink-0" />
          <span>Reserved capacity. Live billing is unavailable.</span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading || !usage ? (
        <p className="text-sm text-muted-foreground">Loading workspace quotas...</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2">
                  <Activity className="h-4 w-4" />
                  Total Reserved Resources
                </span>
                <span className="font-mono text-sm">
                  {usage.summary.totalResources.reserved} / {usage.summary.totalResources.limit}
                </span>
              </CardTitle>
              <CardDescription>
                Active and unresolved resources across all environments in this workspace
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProgressBar
                value={usage.summary.totalResources.reserved}
                max={usage.summary.totalResources.limit}
              />
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {usage.summary.quotas.map((q) => (
              <Card key={q.resourceType}>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>{q.label}</span>
                    <Badge variant="default">
                      {q.reserved.count} / {q.limits.maxCount}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Resources</span>
                      <span>
                        {q.reserved.count} / {q.limits.maxCount}
                      </span>
                    </div>
                    <ProgressBar value={q.reserved.count} max={q.limits.maxCount} />
                  </div>

                  {q.limits.maxStorageMb > 0 ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Reserved Storage</span>
                        <span>
                          {q.reserved.storageMb} / {q.limits.maxStorageMb} MiB
                        </span>
                      </div>
                      <ProgressBar value={q.reserved.storageMb} max={q.limits.maxStorageMb} />
                    </div>
                  ) : null}

                  {q.limits.maxMemoryMb > 0 ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Reserved Memory</span>
                        <span>
                          {q.reserved.memoryMb} / {q.limits.maxMemoryMb} MiB
                        </span>
                      </div>
                      <ProgressBar value={q.reserved.memoryMb} max={q.limits.maxMemoryMb} />
                    </div>
                  ) : null}

                  {q.limits.maxCpuMillicores > 0 ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Reserved CPU</span>
                        <span>
                          {q.reserved.cpuMillicores} / {q.limits.maxCpuMillicores} mCPU
                        </span>
                      </div>
                      <ProgressBar
                        value={q.reserved.cpuMillicores}
                        max={q.limits.maxCpuMillicores}
                      />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Allocation & Provisioning Events</CardTitle>
              <CardDescription>
                Append-only ledger of quota reservations, releases, and provisioning outcomes
              </CardDescription>
            </CardHeader>
            <CardContent>
              {usage.events.length === 0 ? (
                <p className="text-sm text-muted-foreground">No usage events recorded yet.</p>
              ) : (
                <div className="divide-y divide-border text-sm">
                  {usage.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="default">{ev.eventType}</Badge>
                        <span className="font-medium">{ev.resourceType}</span>
                        {ev.countDelta !== 0 ? (
                          <span className="text-xs text-muted-foreground">
                            count {ev.countDelta > 0 ? `+${ev.countDelta}` : ev.countDelta}
                          </span>
                        ) : null}
                        {ev.storageMbDelta !== 0 ? (
                          <span className="text-xs text-muted-foreground">
                            storage{' '}
                            {ev.storageMbDelta > 0
                              ? `+${ev.storageMbDelta}`
                              : ev.storageMbDelta}{' '}
                            MiB
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {details && (
            <>
              {details.missingObservations.length > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
                  Missing or unavailable provider observations detected for{' '}
                  {details.missingObservations.map((m) => m.metricId).join(', ')}. Missing samples are marked
                  UNAVAILABLE and are never fabricated as zero.
                </div>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Metered Consumption by Service & Resource ({details.periodKey} UTC)
                  </CardTitle>
                  <CardDescription>
                    Observed metering aggregates (separate from reserved capacity). Historical usage for deleted
                    resources is preserved.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {details.reservedVsObserved.map((svc) => (
                    <div key={svc.resourceType} className="rounded-lg border border-border p-3 space-y-2">
                      <div className="flex items-center justify-between text-sm font-medium">
                        <span>{svc.resourceType}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant={svc.overLimit ? 'warning' : 'secondary'}>
                            Reserved: {svc.reserved.count}/{svc.quota.maxCount}
                          </Badge>
                        </div>
                      </div>
                      {svc.metrics.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No metered observations in this period yet.</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {svc.metrics.map((m, idx) => (
                            <div
                              key={`${m.metricId}-${m.resourceId ?? idx}`}
                              className="rounded border border-border/60 p-2 text-xs flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-medium truncate">{m.metricId}</div>
                                <div className="text-muted-foreground truncate">
                                  {m.resourceName} ({m.resourceStatus})
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono font-semibold">
                                  {m.quality === 'UNAVAILABLE' ? 'UNAVAILABLE' : `${m.observedTotal} ${m.unit}`}
                                </div>
                                <div className="text-[10px] text-muted-foreground">
                                  {m.aggregationMethod} · {m.sampleCount} samples
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Daily Usage History ({details.periodKey} UTC)</CardTitle>
                  <CardDescription>Durable daily UTC aggregates from collected metering windows.</CardDescription>
                </CardHeader>
                <CardContent>
                  {details.dailyHistory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No daily aggregates recorded in this period yet.</p>
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {details.dailyHistory.slice(-20).map((d) => (
                        <div key={d.id} className="flex items-center justify-between py-1.5">
                          <span className="font-mono">
                            {new Date(d.periodStart).toISOString().slice(0, 10)} · {d.metricId}
                          </span>
                          <span className="font-mono">
                            {d.quality === 'UNAVAILABLE' ? 'UNAVAILABLE' : `${d.observedTotal} ${d.unit}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
