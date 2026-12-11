'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import Link from 'next/link';
import { ArrowUpRight, Building2, CircleAlert, Layers, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardGridSkeleton } from '@/components/ui/skeleton';
import { getAdminOverview, getServiceHealth, type AdminOverview, type ServiceHealthResponse } from '@/lib/admin-client';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';

const number = new Intl.NumberFormat();
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function TimeStamp({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function statusText(value: string) {
  const label = formatStatusLabel(value);
  return label === value ? value.toLowerCase().replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase()) : label;
}

function StatusBadge({ value }: { value: string }) {
  const variant = ['READY', 'HEALTHY', 'SUCCEEDED'].includes(value)
    ? 'success'
    : ['FAILED', 'DELETION_FAILED', 'DEGRADED', 'UNAVAILABLE'].includes(value) ? 'warning' : 'secondary';
  return <Badge variant={variant}>{statusText(value)}</Badge>;
}

function Panel({ title, description, children, action }: { title: string; description?: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="console-panel min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <h2 className="font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Breakdown({ items, total }: { items: { label: string; value: number }[]; total: number }) {
  if (!items.length) return <p className="p-5 text-sm text-muted-foreground">No resources recorded.</p>;
  return (
    <dl className="space-y-4 p-5">
      {items.toSorted((a, b) => b.value - a.value).map(({ label, value }) => {
        const share = total === 0 ? 0 : value / total * 100;
        return (
          <div key={label}>
            <div className="flex justify-between gap-3 text-sm">
              <dt>{label}</dt>
              <dd className="shrink-0 tabular-nums">
                {number.format(value)} <span className="text-xs text-muted-foreground">({share.toFixed(share > 0 && share < 1 ? 1 : 0)}%)</span>
              </dd>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${share}%` }} />
            </div>
          </div>
        );
      })}
    </dl>
  );
}

export default function AdminOverviewPage() {
  const [overview, setOverview] = React.useState<AdminOverview | null>(null);
  const [health, setHealth] = React.useState<ServiceHealthResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [overviewFailed, setOverviewFailed] = React.useState(false);
  const [healthFailed, setHealthFailed] = React.useState(false);
  const [attentionOnly, setAttentionOnly] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    const [metrics, checks] = await Promise.allSettled([getAdminOverview(), getServiceHealth()]);
    setOverviewFailed(metrics.status === 'rejected');
    setHealthFailed(checks.status === 'rejected');
    if (metrics.status === 'fulfilled') setOverview(metrics.value);
    if (checks.status === 'fulfilled') setHealth(checks.value);
    setLoading(false);
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const totalResources = overview?.resourcesByService.reduce((total, { count }) => total + count, 0) ?? 0;
  const healthy = health?.items.filter(({ status }) => status === 'HEALTHY').length ?? 0;
  const otherChecks = health ? health.items.length - healthy : 0;
  const serviceChecks = health?.items.filter(({ status }) => !attentionOnly || status !== 'HEALTHY') ?? [];
  const metrics = overview ? [
    { label: 'Registered users', value: number.format(overview.users.total), detail: `${number.format(overview.users.active)} active · ${number.format(overview.users.suspended)} suspended`, icon: Users, href: '/admin/users' },
    { label: 'Workspaces', value: number.format(overview.workspaces.total), detail: `${number.format(overview.workspaces.active)} active · ${number.format(overview.workspaces.suspended)} suspended`, icon: Building2, href: '/admin/workspaces' },
    { label: 'Resources', value: number.format(totalResources), detail: `${number.format(overview.resourcesByService.length)} service types · excludes deleted`, icon: Layers, href: '#resources' },
    { label: 'Failed operations', value: number.format(overview.failedOperationsCount), detail: 'Review failed operations', icon: CircleAlert, href: '/admin/operations?status=FAILED' },
  ] : [];

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <AdminPageHeader
        title="Platform Overview"
        description={overview ? <>Platform snapshot <TimeStamp value={overview.observedAt} /></> : 'Platform usage and operational health'}
        onRefresh={() => void load()}
        loading={loading}
        refreshLabel="Refresh overview"
      />

      {overviewFailed && <p role="alert" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">{overview ? 'Overview refresh failed. Showing the last loaded snapshot.' : 'Overview metrics are unavailable.'}</p>}
      {loading && !overview && <CardGridSkeleton count={4} />}
      {overview && (
        <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
          {metrics.map(({ label, value, detail, icon: Icon, href }) => {
            const card = (
              <>
                <span className="flex items-center justify-between gap-2"><span className="landing-icon"><Icon size={18} aria-hidden="true" /></span><ArrowUpRight size={15} aria-hidden="true" className="text-muted-foreground" /></span>
                <span className="mt-4 block text-xs font-medium text-muted-foreground">{label}</span>
                <span className="mt-0.5 block text-3xl font-semibold tabular-nums tracking-tight">{value}</span>
                <span className="mt-2 block text-xs text-muted-foreground">{detail}</span>
              </>
            );
            return href.startsWith('#')
              ? <a href={href} key={label} className="landing-card block">{card}</a>
              : <Link href={href} key={label} className="landing-card block">{card}</Link>;
          })}
        </div>
      )}

      <Panel title="Service health" description={health ? <>Checked <TimeStamp value={health.observedAt} /> · {healthy} healthy · {otherChecks} other states</> : undefined}
        action={<Link className="product-inline-link" href="/admin/capacity">Capacity &amp; health <ArrowUpRight size={14} aria-hidden="true" /></Link>}>
        {healthFailed && <p role="alert" className="border-b border-border px-5 py-3 text-sm text-muted-foreground">{health ? 'Refresh failed. Showing the last loaded service checks.' : 'Service checks are unavailable.'}</p>}
        {health ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3" aria-label="Filter service checks">
              <Button type="button" size="sm" variant={attentionOnly ? 'outline' : 'default'} aria-pressed={!attentionOnly} onClick={() => setAttentionOnly(false)}>All checks ({health.items.length})</Button>
              <Button type="button" size="sm" variant={attentionOnly ? 'default' : 'outline'} aria-pressed={attentionOnly} onClick={() => setAttentionOnly(true)}>Non-healthy ({otherChecks})</Button>
            </div>
            {serviceChecks.length ? (
              <ul className="grid gap-px bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-3">
                {serviceChecks.map((item) => (
                  <li key={item.key} className="min-w-0 space-y-2 bg-[var(--card)] px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-sm font-medium">{item.name}</h3>
                      <StatusBadge value={item.status} />
                    </div>
                    <p className="break-words text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">{item.latencyMs === null ? 'Latency unavailable' : `${number.format(item.latencyMs)} ms`} · <TimeStamp value={item.observedAt} /></p>
                  </li>
                ))}
              </ul>
            ) : <p className="p-5 text-sm text-muted-foreground">{attentionOnly ? 'No non-healthy checks reported.' : 'No service checks reported.'}</p>}
          </>
        ) : loading ? <p className="p-5 text-sm text-muted-foreground">Loading service checks…</p> : null}
      </Panel>

      {overview && (
        <>
          <div id="resources" className="grid scroll-mt-20 items-start gap-5 xl:grid-cols-2">
            <Panel title="Resources by service" description="Provisioned resource records, excluding deleted resources.">
              <Breakdown items={overview.resourcesByService.map(({ type, count }) => ({ label: formatResourceTypeLabel(type), value: count }))} total={totalResources} />
            </Panel>
            <Panel title="Resource lifecycle" description="Current state of all non-deleted resources.">
              <Breakdown items={overview.resourcesByStatus.map(({ status, count }) => ({ label: statusText(status), value: count }))} total={totalResources} />
            </Panel>
          </div>

          <Panel title="Recent provisioning operations" description={`Latest ${overview.recentOperations.length} operations across workspaces.`}
            action={<Link className="product-inline-link" href="/admin/operations">View operations <ArrowUpRight size={14} aria-hidden="true" /></Link>}>
            {overview.recentOperations.length ? (
              <ul className="divide-y divide-border">
                {overview.recentOperations.map((op) => (
                  <li key={op.id} className="px-5 py-4">
                    <div className="grid items-start gap-2 text-sm sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <div className="min-w-0 break-words"><p className="font-medium">{op.resource.name}</p><p className="text-xs text-muted-foreground">{formatResourceTypeLabel(op.resource.type)} · {op.workspace.name}</p></div>
                      <p className="text-xs text-muted-foreground">{statusText(op.type)} · Resource {statusText(op.resource.status).toLowerCase()}</p>
                      <p className="text-xs text-muted-foreground"><TimeStamp value={op.createdAt} /></p>
                      <div><StatusBadge value={op.status} /></div>
                    </div>
                    {op.errorMessage && (
                      <details className="mt-2 text-xs text-muted-foreground">
                        <summary className="cursor-pointer font-medium">Operation error</summary>
                        <p className="mt-2 whitespace-pre-wrap break-all rounded bg-muted p-3">{op.errorMessage}</p>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="p-5 text-sm text-muted-foreground">No provisioning operations recorded.</p>}
          </Panel>

          <Panel title="Recent admin activity" description={`Latest ${overview.recentAdminAudits.length} administrative audit events.`}
            action={<Link className="product-inline-link" href="/admin/audit">View audit log <ArrowUpRight size={14} aria-hidden="true" /></Link>}>
            {overview.recentAdminAudits.length ? (
              <ul className="divide-y divide-border">
                {overview.recentAdminAudits.map((event) => (
                  <li className="px-5 py-4" key={event.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="break-all font-mono text-xs font-medium">{event.action}</h3>
                      <Badge>{statusText(event.actorRole)}</Badge>
                    </div>
                    <p className="mt-2 break-words text-sm">{event.reason}</p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">{event.actor.email} · <TimeStamp value={event.createdAt} /></p>
                  </li>
                ))}
              </ul>
            ) : <p className="p-5 text-sm text-muted-foreground">No administrative audit events recorded.</p>}
          </Panel>
        </>
      )}
    </div>
  );
}

