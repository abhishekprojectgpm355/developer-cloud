'use client';

import * as React from 'react';
import { History } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { listAuditEvents, type AuditEventItem } from '@/lib/workspace-client';
import { formatStatusLabel } from '@/lib/format-labels';

function formatEventMetadata(metadata: Record<string, unknown> | null): string {
  if (!metadata) return '';
  const hiddenKeys = new Set(['provider', 'backend', 'runnerType', 'storagePath', 'realmName', 'keycloakClientUuid']);
  const parts = Object.entries(metadata)
    .filter(([k, v]) => !hiddenKeys.has(k) && v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  return parts.length > 0 ? ` • ${parts.join(' · ')}` : '';
}

export default function ActivityPage() {
  const { activeWorkspace } = useDashboardUser();
  const [events, setEvents] = React.useState<AuditEventItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const limit = 25;

  const loadEvents = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listAuditEvents(activeWorkspace.id, limit, offset);
      setEvents(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, offset]);

  React.useEffect(() => {
    setOffset(0);
  }, [activeWorkspace?.id]);

  React.useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  if (!activeWorkspace) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Activity</h1>
        <p className="text-sm text-[var(--muted-foreground)] mt-1">
          Append-only audit trail for <span className="font-medium text-[var(--foreground)]">{activeWorkspace.name}</span>
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]">
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4" /> Workspace Audit Events ({total})
          </CardTitle>
          <CardDescription>Workspace activity and security audit trail.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-[var(--muted-foreground)]">Loading activity...</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">No activity events recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2.5 text-sm">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant="default">{formatStatusLabel(ev.action)}</Badge>
                      <span className="font-medium">{ev.actor.name}</span>
                      <span className="text-xs text-[var(--muted-foreground)]">({ev.actor.email})</span>
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)] font-mono">
                      {formatStatusLabel(ev.targetType)}: {ev.targetId}
                      {formatEventMetadata(ev.metadata)}
                    </div>
                  </div>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
              {total > limit && (
                <div className="flex items-center justify-between pt-2">
                  <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                    Previous
                  </Button>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    Showing {offset + 1}–{Math.min(offset + limit, total)} of {total}
                  </span>
                  <Button variant="outline" size="sm" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
