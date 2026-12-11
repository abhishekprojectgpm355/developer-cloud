'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Box, Plus, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/state-panel';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';
import { listWorkspaceResources, statusBadgeVariant, type ResourceItem } from '@/lib/resource-client';

type Inventory = {
  workspaceId: string;
  includeDeleted: boolean;
  resources: ResourceItem[];
  error?: string;
};

export default function ResourcesPage() {
  const { activeWorkspace } = useDashboardUser();
  const workspaceId = activeWorkspace?.id;
  const [includeDeleted, setIncludeDeleted] = React.useState(false);
  const [showSimulations, setShowSimulations] = React.useState(false);
  const [refresh, setRefresh] = React.useState(0);
  const [inventory, setInventory] = React.useState<Inventory>();
  const current = inventory?.workspaceId === workspaceId && inventory?.includeDeleted === includeDeleted
    ? inventory
    : undefined;
  const hasPending = current?.resources.some(({ status }) => status === 'PROVISIONING' || status === 'DELETING') ?? false;

  React.useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load(id: string) {
      try {
        const resources = await listWorkspaceResources(id, includeDeleted);
        if (cancelled) return;
        setInventory({ workspaceId: id, includeDeleted, resources });
        if (resources.some(({ status }) => status === 'PROVISIONING' || status === 'DELETING')) {
          timer = setTimeout(() => void load(id), 2000);
        }
      } catch (error) {
        if (!cancelled) {
          setInventory({ workspaceId: id, includeDeleted, resources: [], error: error instanceof Error ? error.message : 'Unable to load resources.' });
        }
      }
    }
    void load(workspaceId);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspaceId, includeDeleted, refresh]);

  const items = current?.resources.filter((resource) => showSimulations || !resource.isSimulation);
  const canCreate = Boolean(activeWorkspace && ['OWNER', 'ADMIN', 'DEVELOPER'].includes(activeWorkspace.role));
  const reload = () => setRefresh((value) => value + 1);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Resources</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/operations" className="product-action">Operations</Link>
          {!canCreate && <Link href="/dashboard/resources/new" className="product-action">Service catalog</Link>}
          {canCreate && <Link href="/dashboard/resources/new" className="product-action product-action-primary">
            <Plus size={16} aria-hidden="true" /> New resource
          </Link>}
        </div>
      </div>
      {current?.error ? <ErrorState title="Resources unavailable" message={current.error} onRetry={reload} /> : (
        <section className="console-panel" aria-label="Resource inventory">
          <div className="console-panel-header">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={includeDeleted} onChange={(event) => setIncludeDeleted(event.target.checked)} className="accent-[var(--primary)]" />
                Include deleted
              </label>
              {current?.resources.some((resource) => resource.isSimulation) && (
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={showSimulations} onChange={(event) => setShowSimulations(event.target.checked)} className="accent-[var(--primary)]" />
                  Include simulations
                </label>
              )}
            </div>
            <Button size="icon" variant="ghost" aria-label="Refresh resources" onClick={reload}>
              <RefreshCw size={16} aria-hidden="true" />
            </Button>
          </div>
          {hasPending && <p role="status" className="sr-only">Updating pending resources</p>}
          {!items ? <p role="status" className="px-5 py-8 text-sm text-muted-foreground">Loading resources…</p> : items.length ? (
            <ul className="divide-y divide-border">
              {items.map((resource) => (
                <li key={resource.id}>
                  <Link href={`/dashboard/resources/${encodeURIComponent(resource.id)}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-muted sm:px-5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border text-[var(--primary)]">
                      <Box size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-[8rem] flex-1">
                      <p className="break-words text-sm font-medium">{resource.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[formatResourceTypeLabel(resource.type), resource.environment?.project?.name, resource.environment?.name].filter(Boolean).join(' / ')}
                      </p>
                    </div>
                    {resource.isSimulation && <Badge variant="secondary">Simulation</Badge>}
                    <Badge variant={statusBadgeVariant(resource.status)}>{formatStatusLabel(resource.status)}</Badge>
                    <ArrowUpRight size={14} className="text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-5 py-10 text-center">
              <Box size={23} className="mx-auto mb-3 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-medium">No resources to display</p>
              {canCreate && <Link href="/dashboard/resources/new" className="product-inline-link mt-2">Browse services</Link>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
