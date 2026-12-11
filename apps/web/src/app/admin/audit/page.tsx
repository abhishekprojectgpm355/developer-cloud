'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  listAdminAuditEvents,
  listAdminMembers,
  type PlatformAdminRole,
} from '@/lib/admin-client';

export default function AdminAuditPage() {
  const [audits, setAudits] = React.useState<
    Array<{
      id: string;
      action: string;
      actorRole: PlatformAdminRole;
      targetType: string;
      targetId: string;
      reason: string;
      outcome: string;
      createdAt: string;
      actor: { id: string; name: string; email: string };
    }>
  >([]);
  const [members, setMembers] = React.useState<
    Array<{
      id: string;
      role: PlatformAdminRole;
      isActive: boolean;
      createdAt: string;
      user: { id: string; name: string; email: string; emailVerified: boolean };
    }>
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [au, mem] = await Promise.all([
        listAdminAuditEvents(),
        listAdminMembers().catch(() => []),
      ]);
      setAudits(au.items);
      setMembers(mem);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit events');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Platform Audit & Admin Roles"
        description={<>Append-only platform administrative audit history and active administrator roster.</>}
        onRefresh={() => void load()} loading={loading}
      />

      {error ? (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {members.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Platform Administrator Roster</CardTitle>
            <CardDescription>
              Separate from workspace OWNER/ADMIN roles. Initial owner bootstrapped via CLI.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {members.map((m) => (
              <div key={m.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border p-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-medium">{m.user.name}</p>
                  <p className="break-all text-muted-foreground">{m.user.email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={m.isActive ? 'default' : 'secondary'}>{m.role}</Badge>
                  <Badge variant={m.isActive ? 'success' : 'secondary'}>
                    {m.isActive ? 'Active' : 'Revoked'}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Administrative Audit History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="admin-table-scroll" role="region" aria-label="Administrative audit events" tabIndex={0}>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Target</th>
                  <th className="py-2 pr-4">Reason</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((ev) => (
                  <tr key={ev.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-muted-foreground">
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-4">
                      {ev.actor.email} ({ev.actorRole})
                    </td>
                    <td className="py-2 pr-4 font-mono font-medium">{ev.action}</td>
                    <td className="py-2 pr-4 font-mono">
                      {ev.targetType}:{ev.targetId}
                    </td>
                    <td className="py-2 pr-4">{ev.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
