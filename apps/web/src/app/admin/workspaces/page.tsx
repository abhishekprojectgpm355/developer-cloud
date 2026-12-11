'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { Search } from 'lucide-react';
import { useAdminProfile } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  listAdminWorkspaces,
  restoreAdminWorkspace,
  suspendAdminWorkspace,
  type AdminWorkspaceItem,
} from '@/lib/admin-client';

export default function AdminWorkspacesPage() {
  const { profile } = useAdminProfile();
  const [workspaces, setWorkspaces] = React.useState<AdminWorkspaceItem[]>([]);
  const [query, setQuery] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canMutate = profile?.role === 'PLATFORM_OWNER' || profile?.role === 'PLATFORM_ADMIN';

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminWorkspaces(query);
      setWorkspaces(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspaces');
    } finally {
      setLoading(false);
    }
  }, [query]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSuspend(ws: AdminWorkspaceItem) {
    if (!reason.trim()) {
      setError('Enter an administrative reason before suspending a workspace.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await suspendAdminWorkspace(ws.id, reason.trim());
      setNotice(`Suspended workspace ${ws.name}. New resource creation is blocked.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to suspend workspace');
    }
  }

  async function handleRestore(ws: AdminWorkspaceItem) {
    setError(null);
    setNotice(null);
    try {
      await restoreAdminWorkspace(ws.id, reason.trim() || 'Administrative restoration');
      setNotice(`Restored workspace ${ws.name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore workspace');
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Workspace Administration"
        description={<>Inspect workspace inventory, plans, and enforce administrative suspension without destroying customer resources.</>}
        onRefresh={() => void load()} loading={loading}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Search & Administrative Reason</CardTitle>
          <CardDescription>Required for workspace suspension or restoration.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search workspace name or slug..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Input
            placeholder="Administrative reason..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </CardContent>
      </Card>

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
        <CardContent className="pt-6">
          <div className="admin-table-scroll" role="region" aria-label="Workspace directory" tabIndex={0}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-4">Workspace</th>
                  <th className="py-2 pr-4">Admin Status</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Inventory</th>
                  <th className="py-2 pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {workspaces.map((ws) => {
                  const suspended = ws.adminControl?.status === 'SUSPENDED';
                  return (
                    <tr key={ws.id} className="border-b last:border-0">
                      <td className="py-3 pr-4">
                        <p className="font-medium">{ws.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{ws.slug}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={suspended ? 'warning' : 'success'}>
                          {suspended ? 'SUSPENDED' : 'ACTIVE'}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {ws.planAssignment
                          ? `${ws.planAssignment.plan.code} v${ws.planAssignment.planVersion.versionNumber}`
                          : ws.entitlement?.tier ?? 'FREE'}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {ws._count.members} members, {ws._count.projects} projects, {ws._count.resources} resources
                      </td>
                      <td className="py-3 pr-4">
                        {canMutate ? (
                          suspended ? (
                            <Button size="sm" variant="outline" onClick={() => void handleRestore(ws)}>
                              Restore
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => void handleSuspend(ws)}>
                              Suspend
                            </Button>
                          )
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
