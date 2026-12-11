'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Layers, Plus } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { formatStatusLabel } from '@/lib/format-labels';

export default function WorkspacesPage() {
  const router = useRouter();
  const { workspaces, activeWorkspace, setActiveWorkspaceId } = useDashboardUser();

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Workspaces</h1>
        <Link href="/dashboard/workspaces/new" className="product-action product-action-primary">
          <Plus size={16} aria-hidden="true" /> New workspace
        </Link>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border bg-[var(--card)]">
        {workspaces.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No workspaces yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {workspaces.map((workspace) => {
              const active = workspace.id === activeWorkspace?.id;
              return (
                <li key={workspace.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveWorkspaceId(workspace.id);
                      router.push('/dashboard');
                    }}
                    className="flex w-full cursor-pointer items-center gap-3 px-4 py-4 text-left hover:bg-[var(--muted)] sm:px-6"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--muted)] text-[var(--primary)]">
                      <Layers size={18} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{workspace.name}</span>
                      <span className="block text-xs text-muted-foreground">{formatStatusLabel(workspace.role)}</span>
                    </span>
                    {active ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--primary)]">
                        <Check size={14} aria-hidden="true" /> Active
                      </span>
                    ) : <ArrowRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
