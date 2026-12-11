'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { useAdminProfile } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  listAdminUsers,
  restoreAdminUser,
  revokeAdminUserSessions,
  suspendAdminUser,
  type AdminUserItem,
} from '@/lib/admin-client';

export default function AdminUsersPage() {
  const { profile } = useAdminProfile();
  const [users, setUsers] = React.useState<AdminUserItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [query, setQuery] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const requestVersion = React.useRef(0);
  const [reason, setReason] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canMutate = profile?.role === 'PLATFORM_OWNER' || profile?.role === 'PLATFORM_ADMIN';

  const load = React.useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminUsers(query, page);
      if (version !== requestVersion.current) return;
      setPageSize(res.pageSize);
      setUsers(res.items);
      setTotal(res.total);
    } catch (err) {
      if (version === requestVersion.current) setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [query, page]);

  React.useEffect(() => {
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  async function handleSuspend(user: AdminUserItem) {
    if (!reason.trim()) {
      setError('Enter an administrative reason above before suspending a user.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await suspendAdminUser(user.id, reason.trim());
      setNotice(`Suspended ${user.email} and revoked active platform sessions.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to suspend user');
    }
  }

  async function handleRestore(user: AdminUserItem) {
    setError(null);
    setNotice(null);
    try {
      await restoreAdminUser(user.id, reason.trim() || 'Administrative restoration');
      setNotice(`Restored ${user.email}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore user');
    }
  }

  async function handleRevokeSessions(user: AdminUserItem) {
    setError(null);
    setNotice(null);
    try {
      const res = await revokeAdminUserSessions(
        user.id,
        reason.trim() || 'Administrative session revocation',
      );
      setNotice(`Revoked ${res.revokedCount} platform session(s) for ${user.email}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke sessions');
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="User Management"
        description={<>{total.toLocaleString()} matching users. Open a user’s usage report to see services and activity by workspace.</>}
        onRefresh={() => void load()} loading={loading}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Find a user</CardTitle>
          <CardDescription>
            Search by name or email to open a user’s service usage report.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by name or email..."
              value={query}
              aria-label="Search users"
              onChange={(e) => { setPage(1); setQuery(e.target.value); }}
            />
          </div>
          {canMutate && (
            <Input aria-label="Administrative action reason" placeholder="Administrative action reason"
              value={reason} onChange={(e) => setReason(e.target.value)} />
          )}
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
          <div className="admin-table-scroll" role="region" aria-label="User directory" tabIndex={0}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Verified</th>
                  <th className="py-2 pr-4">Admin Role</th>
                  <th className="py-2 pr-4">Workspaces / Sessions</th>
                  <th className="py-2 pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSuspended = u.accountControl?.status === 'SUSPENDED';
                  return (
                    <tr key={u.id} className="border-b last:border-0">
                      <td className="py-3 pr-4">
                        <Link className="font-semibold text-[var(--primary)] hover:underline" href={`/admin/users/${encodeURIComponent(u.id)}`}>{u.name}</Link>
                        <p className="font-mono text-xs text-muted-foreground">{u.email}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={isSuspended ? 'warning' : 'success'}>
                          {isSuspended ? 'SUSPENDED' : 'ACTIVE'}
                        </Badge>
                        {isSuspended && u.accountControl?.suspensionReason ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {u.accountControl.suspensionReason}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={u.emailVerified ? 'success' : 'secondary'}>
                          {u.emailVerified ? 'Verified' : 'Unverified'}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4">
                        {u.platformAdminMember?.isActive ? (
                          <Badge variant="default">{u.platformAdminMember.role}</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {u._count.memberships} ws / {u._count.sessions} sessions
                      </td>
                      <td className="py-3 pr-4">
                        <Link className="product-inline-link mb-2 whitespace-nowrap" href={`/admin/users/${encodeURIComponent(u.id)}`} aria-label={`View usage for ${u.email}`}>View usage</Link>
                        {canMutate ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {isSuspended ? (
                              <Button size="sm" variant="outline" onClick={() => void handleRestore(u)}>
                                Restore
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={u.id === profile?.userId}
                                onClick={() => void handleSuspend(u)}
                              >
                                Suspend
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleRevokeSessions(u)}
                            >
                              Revoke Sessions
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!loading && users.length === 0 && <p className="py-4 text-sm text-muted-foreground">No users match this search.</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / pageSize))}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page * pageSize >= total || loading} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
