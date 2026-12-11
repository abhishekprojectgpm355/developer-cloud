'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Box,
  Clock,
  Database,
  Globe,
  HardDrive,
  ListOrdered,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { getWorkspaceQuotas, type WorkspaceQuotasResponse } from '@/lib/resource-client';

const SERVICES_CATALOG = [
  {
    type: 'POSTGRESQL',
    name: 'PostgreSQL',
    href: '/dashboard/databases',
    icon: Database,
    subtitle: 'Managed relational databases',
  },
  {
    type: 'OBJECT_STORAGE',
    name: 'Object Storage',
    href: '/dashboard/storage',
    icon: HardDrive,
    subtitle: 'Private buckets & signed links',
  },
  {
    type: 'APP_AUTH',
    name: 'Authentication',
    href: '/dashboard/auth',
    icon: ShieldCheck,
    subtitle: 'OAuth 2.0 & OIDC identity',
  },
  {
    type: 'STATIC_SITE',
    name: 'Static Hosting',
    href: '/dashboard/static-hosting',
    icon: Globe,
    subtitle: 'Static websites & previews',
  },
  {
    type: 'CONTAINER_APP',
    name: 'Container Hosting',
    href: '/dashboard/containers',
    icon: Box,
    subtitle: 'Isolated container workloads',
  },
  {
    type: 'CACHE_INSTANCE',
    name: 'Cache',
    href: '/dashboard/cache',
    icon: Zap,
    subtitle: 'Key-value caching with TTL',
  },
  {
    type: 'MESSAGE_QUEUE',
    name: 'Message Queues',
    href: '/dashboard/queues',
    icon: ListOrdered,
    subtitle: 'Background job queues',
  },
  {
    type: 'SCHEDULED_JOB',
    name: 'Scheduled Jobs',
    href: '/dashboard/schedules',
    icon: Clock,
    subtitle: 'Cron job schedules',
  },
] as const;

export default function UnifiedResourceCatalogPage() {
  const { activeWorkspace } = useDashboardUser();
  const workspaceId = activeWorkspace?.id;
  const [load, setLoad] = React.useState<{ workspaceId: string; quotas: WorkspaceQuotasResponse }>();

  React.useEffect(() => {
    if (!workspaceId) return;
    let ignore = false;
    getWorkspaceQuotas(workspaceId).then(
      (quotas) => { if (!ignore) setLoad({ workspaceId, quotas }); },
      () => { if (!ignore) setLoad(undefined); },
    );
    return () => { ignore = true; };
  }, [workspaceId]);

  const quotas = load?.workspaceId === workspaceId ? load?.quotas : undefined;
  const quotaByType = new Map((quotas?.quotas ?? []).map((quota) => [quota.resourceType, quota]));

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/dashboard/resources" className="text-sm font-medium text-muted-foreground hover:text-foreground">Resources</Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">New resource</h1>
        </div>
        <Link href="/dashboard/applications/new" className="product-action">App templates</Link>
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {SERVICES_CATALOG.map(({ type, name, href, icon: Icon, subtitle }) => {
          const quota = quotaByType.get(type);
          const atLimit = quota && quota.reserved.count >= quota.limits.maxCount;
          return (
            <li key={type}>
              <Link href={href} className="product-service h-full">
                <Icon size={20} className="text-[var(--primary)]" aria-hidden="true" />
                <ArrowRight size={15} className="text-muted-foreground" aria-hidden="true" />
                <div className="col-span-2 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
                  </div>
                  {quota && <Badge variant={atLimit ? 'warning' : 'secondary'}>
                    {quota.reserved.count}/{quota.limits.maxCount} used
                  </Badge>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
