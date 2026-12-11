'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { useAdminProfile } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  assignWorkspacePlan,
  createEntitlementOverride,
  listAdminPlans,
  listAdminWorkspaces,
  type AdminPlanItem,
  type AdminWorkspaceItem,
} from '@/lib/admin-client';

export default function AdminPlansPage() {
  const { profile } = useAdminProfile();
  const [plans, setPlans] = React.useState<AdminPlanItem[]>([]);
  const [workspaces, setWorkspaces] = React.useState<AdminWorkspaceItem[]>([]);
  const [selectedWs, setSelectedWs] = React.useState('');
  const [selectedPlan, setSelectedPlan] = React.useState('FREE');
  const [reason, setReason] = React.useState('');
  const [overrideType, setOverrideType] = React.useState('STATIC_SITE');
  const [overrideCount, setOverrideCount] = React.useState('4');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canMutate = profile?.role === 'PLATFORM_OWNER' || profile?.role === 'PLATFORM_ADMIN';

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [planList, wsRes] = await Promise.all([listAdminPlans(), listAdminWorkspaces()]);
      setPlans(planList);
      setWorkspaces(wsRes.items);
      if (!selectedWs && wsRes.items.length > 0) setSelectedWs(wsRes.items[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load plans');
    } finally {
      setLoading(false);
    }
  }, [selectedWs]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleAssignPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedWs || !reason.trim()) {
      setError('Workspace and reason are required.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await assignWorkspacePlan(selectedWs, selectedPlan, reason.trim());
      setNotice(`Assigned plan ${selectedPlan} to workspace.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign plan');
    }
  }

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedWs || !reason.trim()) {
      setError('Workspace and reason are required.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createEntitlementOverride(selectedWs, {
        resourceType: overrideType,
        maxCount: Number(overrideCount),
        reason: reason.trim(),
      });
      setNotice(`Created entitlement override for ${overrideType} (maxCount=${overrideCount}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create override');
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Plans & Entitlements"
        description={<>Manage versioned local plans, workspace plan assignments, and atomic entitlement overrides.</>}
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

      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const latest = p.versions[0];
          return (
            <Card key={p.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{p.name}</CardTitle>
                  <Badge variant="secondary">
                    {p.code} v{latest?.versionNumber ?? 1}
                  </Badge>
                </div>
                <CardDescription>{p.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p>
                  <span className="font-medium">Max Total Resources:</span>{' '}
                  {latest?.maxTotalResources ?? 10} | <span className="font-medium">Assigned:</span>{' '}
                  {p._count.assignments}
                </p>
                {latest ? (
                  <div className="grid grid-cols-2 gap-1.5 pt-2">
                    {Object.entries(latest.quotasJson).map(([k, q]) => (
                      <div key={k} className="rounded border p-2">
                        <p className="font-mono font-medium">{k}</p>
                        <p className="text-muted-foreground">
                          count {q.maxCount}, storage {q.maxStorageMb}M, mem {q.maxMemoryMb}M
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {canMutate ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Assign Workspace Plan</CardTitle>
              <CardDescription>
                Reducing quotas does not delete existing resources; over-limit workspaces cannot allocate more.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAssignPlan} className="space-y-3">
                <div className="space-y-1">
                  <Label>Workspace</Label>
                  <select
                    value={selectedWs}
                    onChange={(e) => setSelectedWs(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name} ({ws.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Plan</Label>
                  <select
                    value={selectedPlan}
                    onChange={(e) => setSelectedPlan(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {plans.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name} ({p.code})
                      </option>
                    ))}
                  </select>
                </div>
                <Input
                  placeholder="Reason for plan change..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button type="submit" size="sm">
                  Assign Plan
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Create Entitlement Override</CardTitle>
              <CardDescription>
                Override a specific service count limit for the selected workspace.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleOverride} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Service</Label>
                    <select
                      value={overrideType}
                      onChange={(e) => setOverrideType(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    >
                      <option value="OBJECT_STORAGE">OBJECT_STORAGE</option>
                      <option value="POSTGRESQL">POSTGRESQL</option>
                      <option value="APP_AUTH">APP_AUTH</option>
                      <option value="STATIC_SITE">STATIC_SITE</option>
                      <option value="CONTAINER_APP">CONTAINER_APP</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Max Count</Label>
                    <Input
                      type="number"
                      min={0}
                      value={overrideCount}
                      onChange={(e) => setOverrideCount(e.target.value)}
                    />
                  </div>
                </div>
                <Input
                  placeholder="Reason for override..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button type="submit" size="sm" variant="outline">
                  Apply Override
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
