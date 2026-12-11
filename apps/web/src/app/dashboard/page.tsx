'use client';

import * as React from 'react';
import Link from 'next/link';
import { Activity, ArrowRight, Box, CircleAlert, FolderKanban, Layers3, Plus, Rocket } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { CardGridSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state-panel';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';
import { getWorkspaceOverview, type WorkspaceOverviewResponse } from '@/lib/workspace-client';

type LoadResult =
  | { workspaceId: string; overview: WorkspaceOverviewResponse }
  | { workspaceId: string; error: string };

export default function DashboardOverviewPage() {
  const { activeWorkspace } = useDashboardUser();
  const workspaceId = activeWorkspace?.id;
  const [result, setResult] = React.useState<LoadResult>();
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!workspaceId) return;
    let ignore = false;
    getWorkspaceOverview(workspaceId).then(
      (overview) => {
        if (!ignore) setResult({ workspaceId, overview });
      },
      (err: unknown) => {
        if (!ignore) setResult({ workspaceId, error: err instanceof Error ? err.message : 'Overview unavailable' });
      },
    );
    return () => { ignore = true; };
  }, [workspaceId, attempt]);

  if (!activeWorkspace) {
    return <Link href="/dashboard/workspaces/new" className="product-action product-action-primary">Create workspace</Link>;
  }

  const current = result?.workspaceId === workspaceId ? result : undefined;
  const overview = current && 'overview' in current ? current.overview : undefined;
  const canCreate = ['OWNER', 'ADMIN', 'DEVELOPER'].includes(activeWorkspace.role);
  const metrics = overview && [
    { label: 'Projects', value: overview.projectCount, href: '/dashboard/projects', icon: FolderKanban },
    { label: 'Resources', value: overview.totalResources, href: '/dashboard/resources', icon: Box },
    { label: 'Active deployments', value: overview.activeDeploymentsCount, href: '/dashboard/deployments', icon: Rocket },
    { label: 'Open incidents', value: overview.openIncidentsCount, href: '/dashboard/observability', icon: CircleAlert },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-5 rounded-2xl border border-border bg-[var(--card)] p-5 sm:p-7">
        <div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Overview</h1><p className="mt-1 break-all text-sm text-muted-foreground">{activeWorkspace.name}</p></div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/onboarding#integration-guides" className="product-action">Integration guides</Link>
          {canCreate && <Link href="/dashboard/resources/new" className="product-action product-action-primary">
            <Plus size={16} aria-hidden="true" /> New resource
          </Link>}
        </div>
      </div>
      {!current && <CardGridSkeleton />}
      {current && 'error' in current && (
        <ErrorState title="Overview unavailable" message={current.error} onRetry={() => {
          setResult(undefined);
          setAttempt((value) => value + 1);
        }} />
      )}
      {overview && metrics && (
        <>
          <div className="product-service-grid">
            {metrics.map(({ label, value, href, icon: Icon }) => (
              <Link key={label} href={href} className="product-service">
                <Icon size={18} className="text-[var(--primary)]" aria-hidden="true" />
                <ArrowRight size={14} className="text-muted-foreground" aria-hidden="true" />
                <div className="col-span-2">
                  <span className="block text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
                  <span className="text-xs text-muted-foreground">{label}</span>
                </div>
              </Link>
            ))}
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[1fr_0.65fr]">
            <section className="console-panel">
              <div className="console-panel-header">
                <h2><Activity size={17} aria-hidden="true" /> Recent activity</h2>
                <Link href="/dashboard/activity" className="product-inline-link">View activity</Link>
              </div>
              {overview.recentActivity.length ? (
                <ul className="divide-y divide-border">
                  {overview.recentActivity.slice(0, 6).map((event) => (
                    <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
                      <div className="min-w-0">
                        <p className="break-words font-medium first-letter:uppercase">{formatStatusLabel(event.action).replace(/[._]/g, ' ').replace(/^[A-Z0-9 ]+$/, (label) => label.toLowerCase())}</p>
                        <p className="text-xs text-muted-foreground">{formatResourceTypeLabel(event.targetType)}</p>
                      </div>
                      <time dateTime={event.createdAt} className="text-xs text-muted-foreground">
                        {new Date(event.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-5 py-7 text-sm text-muted-foreground">No activity yet.</p>}
            </section>
            <section className="console-panel">
              <div className="console-panel-header">
                <h2><Layers3 size={17} aria-hidden="true" /> Resource health</h2>
                <Link href="/dashboard/observability" className="product-inline-link">Monitor</Link>
              </div>
              {Object.values(overview.healthCounts).some((count) => count > 0) ? (
                <dl className="divide-y divide-border">
                  {Object.entries(overview.healthCounts).filter(([, count]) => count > 0).map(([status, count]) => (
                    <div key={status} className="flex items-center justify-between px-5 py-3 text-sm">
                      <dt className="text-muted-foreground">{formatStatusLabel(status)}</dt>
                      <dd className="font-medium tabular-nums">{count}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="px-5 py-7 text-sm text-muted-foreground">No health data yet.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
