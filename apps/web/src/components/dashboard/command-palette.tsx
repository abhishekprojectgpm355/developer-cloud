'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { searchWorkspace, type WorkspaceSearchResult } from '@/lib/workspace-client';

const QUICK_PAGES = [
  { title: 'Projects', subtitle: 'Manage projects and environments', href: '/dashboard/projects', category: 'Page' },
  { title: 'Workspaces', subtitle: 'Manage and switch workspaces', href: '/dashboard/workspaces', category: 'Page' },
  { title: 'Operations', subtitle: 'Track provisioning and cleanup', href: '/dashboard/operations', category: 'Page' },
  { title: 'Overview', subtitle: 'Workspace summary and health', href: '/dashboard', category: 'Page' },
  { title: 'Applications', subtitle: 'Application templates and orchestration', href: '/dashboard/applications', category: 'Page' },
  { title: 'Repositories', subtitle: 'Local Managed Git repositories', href: '/dashboard/repositories', category: 'Page' },
  { title: 'CI/CD Pipelines', subtitle: 'Trusted build & deployment pipelines', href: '/dashboard/pipelines', category: 'Page' },
  { title: 'Deployments', subtitle: 'Unified static & container deployments', href: '/dashboard/deployments', category: 'Page' },
  { title: 'PostgreSQL Databases', subtitle: 'PostgreSQL Studio & backups', href: '/dashboard/databases', category: 'Page' },
  { title: 'Object Storage', subtitle: 'S3-compatible buckets & files', href: '/dashboard/storage', category: 'Page' },
  { title: 'Authentication', subtitle: 'OIDC instances & Appearance Studio', href: '/dashboard/auth', category: 'Page' },
  { title: 'Cache', subtitle: 'PostgreSQL-backed HTTP cache', href: '/dashboard/cache', category: 'Page' },
  { title: 'Message Queues', subtitle: 'Transactional job queues', href: '/dashboard/queues', category: 'Page' },
  { title: 'Scheduled Jobs', subtitle: 'Cron schedules and execution history', href: '/dashboard/schedules', category: 'Page' },
  { title: 'Observability', subtitle: 'Metrics, health, logs & alerts', href: '/dashboard/observability', category: 'Page' },
  { title: 'Secrets Manager', subtitle: 'AES-256-GCM encrypted secrets', href: '/dashboard/secrets', category: 'Page' },
  { title: 'Resource Catalog', subtitle: 'Provision new cloud services', href: '/dashboard/resources/new', category: 'Action' },
  { title: 'Developer Onboarding', subtitle: 'Guided v2.0 setup checklist', href: '/dashboard/onboarding', category: 'Page' },
  { title: 'Static Hosting', subtitle: 'Publish static sites', href: '/dashboard/static-hosting', category: 'Page' },
  { title: 'Container Hosting', subtitle: 'Manage container workloads', href: '/dashboard/containers', category: 'Page' },
  { title: 'Team', subtitle: 'Workspace members and invitations', href: '/dashboard/team', category: 'Page' },
  { title: 'API Keys', subtitle: 'Manage scoped credentials', href: '/dashboard/api-keys', category: 'Page' },
  { title: 'Usage', subtitle: 'Workspace resource consumption', href: '/dashboard/usage', category: 'Page' },
  { title: 'Billing', subtitle: 'Plan and statements', href: '/dashboard/billing', category: 'Page' },
  { title: 'Activity', subtitle: 'Workspace audit events', href: '/dashboard/activity', category: 'Page' },
  { title: 'Settings', subtitle: 'Account and workspace preferences', href: '/dashboard/settings', category: 'Page' },
  { title: 'SDK & CLI Documentation', subtitle: 'Developer Cloud v2.0 integration guide', href: '/docs', category: 'Docs' },
];

export function CommandPalette({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  const [remoteResults, setRemoteResults] = React.useState<WorkspaceSearchResult[]>([]);
  const [loading, setLoading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
      setRemoteResults([]);
    }
  }, [open]);

  React.useEffect(() => {
    if (!open || !workspaceId) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      searchWorkspace(workspaceId, trimmed)
        .then((res) => setRemoteResults(res.results ?? []))
        .catch(() => setRemoteResults([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [open, workspaceId, query]);

  if (!open) return null;

  const qLower = query.trim().toLowerCase();
  const filteredPages = qLower
    ? QUICK_PAGES.filter(
        (p) => p.title.toLowerCase().includes(qLower) || p.subtitle.toLowerCase().includes(qLower),
      )
    : QUICK_PAGES.slice(0, 8);

  const items = [...remoteResults, ...filteredPages];

  const handleSelect = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Global search and command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2.5">
          <Search className="h-4 w-4 text-[var(--muted-foreground)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items.length > 0) {
                handleSelect(items[0]!.href);
              }
            }}
            placeholder="Search applications, projects, resources, repos, pipelines, or pages..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted-foreground)]"
            aria-label="Search workspace"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {loading && (
            <p className="px-3 py-2 text-xs text-[var(--muted-foreground)]">Searching workspace...</p>
          )}
          {!loading && items.length === 0 && (
            <p className="px-3 py-4 text-center text-xs text-[var(--muted-foreground)]">
              No matching authorized resources or pages.
            </p>
          )}
          {items.map((item, idx) => (
            <button
              key={`${item.href}-${idx}`}
              type="button"
              onClick={() => handleSelect(item.href)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--muted)] focus:bg-[var(--muted)] focus:outline-none"
            >
              <div>
                <div className="font-medium">{item.title}</div>
                <div className="text-xs text-[var(--muted-foreground)]">{item.subtitle}</div>
              </div>
              <span className="rounded bg-[var(--muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                {item.category}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--muted-foreground)]">
          <span>Tenant-scoped search (secrets &amp; private payloads excluded)</span>
          <span>ESC to close • ENTER to open</span>
        </div>
      </div>
    </div>
  );
}
