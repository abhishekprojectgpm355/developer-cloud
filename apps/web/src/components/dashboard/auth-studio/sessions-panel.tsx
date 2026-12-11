'use client';

import * as React from 'react';
import { LogOut, RefreshCw, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  revokeAllAuthUserSessions,
  revokeAuthSession,
  type AuthSessionItem,
} from '@/lib/app-auth-client';

interface SessionsPanelProps {
  workspaceId: string;
  instanceId: string;
  sessions: AuthSessionItem[];
  loading: boolean;
  canWrite: boolean;
  onRefresh: () => void;
}

export function SessionsPanel({
  workspaceId,
  instanceId,
  sessions,
  loading,
  canWrite,
  onRefresh,
}: SessionsPanelProps) {
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleRevoke(sessionId: string) {
    setBusyId(sessionId);
    setError(null);
    try {
      await revokeAuthSession(workspaceId, instanceId, sessionId);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeAllForUser(kcUserId: string) {
    setBusyId(kcUserId);
    setError(null);
    try {
      await revokeAllAuthUserSessions(workspaceId, instanceId, kcUserId);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke user sessions');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">Active Realm Sessions</CardTitle>
          <CardDescription>
            Active SSO sessions across end users in this authentication instance. Revoking a session forces re-authentication.
          </CardDescription>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRefresh} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <div className="rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
            {error}
          </div>
        )}
        {sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active user sessions found in this realm.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">IP Address</th>
                  <th className="py-2 pr-3">Clients</th>
                  <th className="py-2 pr-3">Last Access</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id} className="border-b border-border/50">
                    <td className="py-2 pr-3 font-mono font-medium">{s.username}</td>
                    <td className="py-2 pr-3 font-mono text-muted-foreground">
                      {s.ipAddress ?? '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {s.clients.map((c) => (
                          <Badge key={c} variant="secondary" className="text-[10px]">
                            {c}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                      {s.lastAccess ? new Date(s.lastAccess).toLocaleString() : '—'}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {canWrite && (
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs text-destructive"
                            onClick={() => void handleRevoke(s.id)}
                            disabled={busyId === s.id}
                          >
                            <ShieldOff className="mr-1 h-3 w-3" />
                            Revoke
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => void handleRevokeAllForUser(s.userId)}
                            disabled={busyId === s.userId}
                            title="Revoke all sessions for this user"
                          >
                            <LogOut className="mr-1 h-3 w-3" />
                            Logout User
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
