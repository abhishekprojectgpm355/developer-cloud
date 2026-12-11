'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { useAdminProfile } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  getCapacityOverview,
  getServiceHealth,
  listServiceAvailability,
  updateServiceAvailability,
  type CapacityOverview,
  type ServiceAvailabilityItem,
  type ServiceHealthResponse,
} from '@/lib/admin-client';

export default function AdminCapacityHealthPage() {
  const { profile } = useAdminProfile();
  const [availability, setAvailability] = React.useState<ServiceAvailabilityItem[]>([]);
  const [capacity, setCapacity] = React.useState<CapacityOverview | null>(null);
  const [health, setHealth] = React.useState<ServiceHealthResponse | null>(null);
  const [reason, setReason] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canOperate =
    profile?.role === 'PLATFORM_OWNER' ||
    profile?.role === 'PLATFORM_ADMIN' ||
    profile?.role === 'PLATFORM_OPERATOR';

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [av, cap, hl] = await Promise.all([
        listServiceAvailability(),
        getCapacityOverview(),
        getServiceHealth(),
      ]);
      setAvailability(av);
      setCapacity(cap);
      setHealth(hl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load capacity & health');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSetAvailability(
    resourceType: string,
    state: ServiceAvailabilityItem['state'],
  ) {
    setError(null);
    setNotice(null);
    try {
      await updateServiceAvailability(
        resourceType,
        state,
        state === 'AVAILABLE' ? '' : `Service ${resourceType} set to ${state} by operator.`,
        reason.trim() || `Operator set ${resourceType} to ${state}`,
      );
      setNotice(`Updated ${resourceType} availability to ${state}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update service availability');
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Capacity & Service Health"
        description={<>Control global service availability, inspect conservative capacity admission limits, and monitor platform health.</>}
        onRefresh={() => void load()} loading={loading}
      />

      {error ? (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          {notice}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Global Service Availability Controls</CardTitle>
          <CardDescription>
            Maintenance or disabled states block new resource creation in the backend while allowing safe cleanup/deletion.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input
            placeholder="Optional administrative reason for availability change..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="space-y-2">
            {availability.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-medium">{item.resourceType}</span>
                  <Badge
                    variant={
                      item.state === 'AVAILABLE'
                        ? 'success'
                        : item.state === 'MAINTENANCE'
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {item.state}
                  </Badge>
                </div>
                {canOperate ? (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={item.state === 'AVAILABLE' ? 'default' : 'outline'}
                      onClick={() => void handleSetAvailability(item.resourceType, 'AVAILABLE')}
                    >
                      Available
                    </Button>
                    <Button
                      size="sm"
                      variant={item.state === 'MAINTENANCE' ? 'default' : 'outline'}
                      onClick={() => void handleSetAvailability(item.resourceType, 'MAINTENANCE')}
                    >
                      Maintenance
                    </Button>
                    <Button
                      size="sm"
                      variant={
                        item.state === 'DISABLED_FOR_NEW_RESOURCES' ? 'default' : 'outline'
                      }
                      onClick={() =>
                        void handleSetAvailability(
                          item.resourceType,
                          'DISABLED_FOR_NEW_RESOURCES',
                        )
                      }
                    >
                      Disable New
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {capacity ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Global Capacity Admission</CardTitle>
            <CardDescription>{capacity.note}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {capacity.services.map((svc) => (
              <div key={svc.resourceType} className="space-y-1 rounded-md border p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold">{svc.resourceType}</span>
                  <span>
                    {svc.reserved.count} / {svc.limits.maxGlobalCount} reserved ({svc.utilizationPct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${Math.min(100, svc.utilizationPct)}%` }}
                  />
                </div>
                <p className="text-muted-foreground">
                  Storage: {svc.reserved.storageMb}/{svc.limits.maxGlobalStorageMb} MiB | Memory:{' '}
                  {svc.reserved.memoryMb}/{svc.limits.maxGlobalMemoryMb} MiB | CPU:{' '}
                  {svc.reserved.cpuMillicores}/{svc.limits.maxGlobalCpuMillicores} mCPU
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {health ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Platform Service Health (11 Components)</CardTitle>
            <CardDescription>
              Last observed at {new Date(health.observedAt).toLocaleString()} (10s TTL cache).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 md:grid-cols-2">
              {health.items.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-md border p-3 text-xs"
                >
                  <div>
                    <p className="font-medium">{item.name}</p>
                    <p className="text-muted-foreground">
                      {item.detail}
                      {item.latencyMs !== null ? ` (${item.latencyMs}ms)` : ''}
                    </p>
                  </div>
                  <Badge
                    variant={
                      item.status === 'HEALTHY'
                        ? 'success'
                        : item.status === 'MAINTENANCE' || item.status === 'DEGRADED'
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {item.status}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
