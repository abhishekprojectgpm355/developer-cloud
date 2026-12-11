'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getAdminUserUsage, type AdminUserUsage } from '@/lib/admin-client';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';

const numbers = new Intl.NumberFormat();
const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

function quantity(value: string, unit: string) {
  const total = BigInt(value);
  if (unit === 'bytes') {
    for (const [scale, label] of [[1_073_741_824n, 'GiB'], [1_048_576n, 'MiB'], [1024n, 'KiB']] as const) {
      if (total >= scale) return `${numbers.format(Number(total * 100n / scale) / 100)} ${label}`;
    }
  }
  return `${numbers.format(total)}${unit === 'count' ? '' : ` ${unit}`}`;
}

export default function AdminUserUsagePage() {
  const { userId } = useParams<{ userId: string }>();
  const [report, setReport] = React.useState<AdminUserUsage | null>(null);
  const [error, setError] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [revision, refresh] = React.useReducer((value: number) => value + 1, 0);
  const [workspaceId, setWorkspaceId] = React.useState('');

  React.useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError(false);
    getAdminUserUsage(userId).then((result) => {
      if (!ignore) setReport(result);
    }, () => {
      if (!ignore) setError(true);
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => { ignore = true; };
  }, [userId, revision]);

  const current = report?.user.id === userId ? report : null;
  const workspace = current?.workspaces.find((item) => item.id === workspaceId) ?? current?.workspaces[0];
  const created = current?.workspaces.reduce((total, item) => total + item.services.reduce((sum, service) => sum + service.createdByUser, 0), 0);
  const actions = current?.workspaces.reduce((total, item) => total + item.actions.reduce((sum, action) => sum + action.count, 0), 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <AdminPageHeader
        title="User service usage"
        description={current ? <>{current.user.name} · {current.user.email}</> : undefined}
        onRefresh={refresh}
        loading={loading}
        refreshLabel="Refresh usage"
      >
        <Link href="/admin/users" className="mb-4 inline-flex items-center gap-2 text-sm text-[#b4c6cb] hover:text-white"><ArrowLeft size={15} aria-hidden="true" /> Users</Link>
      </AdminPageHeader>
      {error && <p role="alert" className="rounded-lg border border-border bg-[var(--card)] p-4 text-sm">{current ? 'Refresh failed. Showing the last loaded report.' : 'Unable to load this user’s usage.'}</p>}
      {loading && !current && <p role="status" className="text-sm text-muted-foreground">Loading usage…</p>}
      {current && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ['Workspace memberships', current.workspaces.length],
              ['Existing resources created by user', created ?? 0],
              ['Recorded user actions this month', actions ?? 0],
            ].map(([label, count]) => (
              <div key={label} className="landing-card">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-2 text-3xl font-semibold tabular-nums">{numbers.format(Number(count))}</p>
              </div>
            ))}
          </div>
          {workspace ? (
            <>
              <div className="landing-card flex flex-wrap items-end justify-between gap-4">
                <label className="space-y-2 text-sm font-medium">
                  <span className="block">Workspace</span>
                  <select value={workspace.id} onChange={(event) => setWorkspaceId(event.target.value)} className="w-full max-w-full rounded-lg border border-border bg-background px-3 py-2">
                    {current.workspaces.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <div className="flex flex-wrap gap-2"><Badge>{workspace.role}</Badge><Badge>{formatStatusLabel(workspace.status)}</Badge><Badge>{month.format(new Date(current.periodStart))} UTC</Badge></div>
              </div>

              <section className="console-panel">
                <div className="border-b border-border p-5">
                  <h2 className="font-semibold">Services and reserved capacity</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Counts exclude deleted resources. Capacity is reserved for the workspace.</p>
                </div>
                {workspace.services.length ? (
                  <div className="admin-table-scroll m-5" role="region" aria-label="Services and reserved capacity" tabIndex={0}>
                    <table className="w-full min-w-[38rem] text-left text-sm">
                      <thead><tr className="border-b border-border text-xs text-muted-foreground">
                        {['Service', 'Workspace resources', 'Created by this user', 'Storage reserved', 'Memory reserved', 'CPU reserved'].map((label) => <th className="pb-3 pr-4" scope="col" key={label}>{label}</th>)}
                      </tr></thead>
                      <tbody className="divide-y divide-border">
                        {workspace.services.map((service) => (
                          <tr key={service.type}>
                            <th scope="row" className="py-3 pr-4 font-medium">{formatResourceTypeLabel(service.type)}</th>
                            <td className="pr-4">{numbers.format(service.resources)}</td>
                            <td className="pr-4">{numbers.format(service.createdByUser)}</td>
                            <td className="pr-4">{numbers.format(service.reservedStorageMiB)} MiB</td>
                            <td className="pr-4">{numbers.format(service.reservedMemoryMiB)} MiB</td>
                            <td>{numbers.format(service.reservedCpuMillicores)} mCPU</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="p-5 text-sm text-muted-foreground">This workspace has no non-deleted resources.</p>}
              </section>
              <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
                <section className="landing-card min-w-0">
                  <h2 className="font-semibold">Measured workspace usage</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Shared workspace totals. Recorded counters cover the current UTC month.</p>
                  {workspace.storage && (
                    <dl className="mt-4 rounded-lg border border-border p-3 text-sm">
                      <dt className="font-medium">Object storage currently used</dt>
                      <dd className="mt-1 text-muted-foreground">{quantity(workspace.storage.usedBytes, 'bytes')} across {numbers.format(workspace.storage.objects)} objects</dd>
                    </dl>
                  )}
                  {workspace.observed.length ? (
                    <ul className="mt-4 divide-y divide-border">
                      {workspace.observed.map((metric) => (
                        <li className="py-3 text-sm" key={metric.metricId + '/' + metric.unit}>
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="break-all font-medium">{metric.metricId}</span>
                            <span className="font-semibold tabular-nums">{metric.quantity === null ? 'Unavailable' : quantity(metric.quantity, metric.unit)}</span>
                          </div>
                          {metric.description && <p className="mt-1 text-xs text-muted-foreground">{metric.description}</p>}
                          {metric.missingSamples > 0 && <p className="mt-1 text-xs text-muted-foreground">{metric.missingSamples} missing samples</p>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-4 text-sm text-muted-foreground">No metered counters recorded for this month.</p>}
                </section>

                <section className="landing-card min-w-0">
                  <h2 className="font-semibold">Recorded actions by this user</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Audited activity in this workspace during {month.format(new Date(current.periodStart))} UTC.</p>
                  {workspace.actions.length ? (
                    <ul className="mt-4 divide-y divide-border">
                      {workspace.actions.toSorted((first, second) => second.count - first.count).map((action) => (
                        <li className="py-3 text-sm" key={action.action}>
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="break-all font-medium">{action.action.replace(/[._]/g, ' ')}</span>
                            <span className="font-semibold tabular-nums">{numbers.format(action.count)}</span>
                          </div>
                          {action.lastAt && <p className="mt-1 text-xs text-muted-foreground">Last recorded <time dateTime={action.lastAt}>{new Date(action.lastAt).toLocaleString()}</time></p>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-4 text-sm text-muted-foreground">No actions recorded for this user in the selected workspace this month.</p>}
                </section>
              </div>
            </>
          ) : <p className="landing-card text-sm text-muted-foreground">This user has no workspace memberships.</p>}
        </>
      )}
    </div>
  );
}
