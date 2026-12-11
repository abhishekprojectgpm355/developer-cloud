'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { AuthAnalyticsResponse } from '@/lib/app-auth-client';

interface AuthAnalyticsPanelProps {
  analytics: AuthAnalyticsResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function AuthAnalyticsPanel({ analytics, loading, onRefresh }: AuthAnalyticsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold">Authentication Analytics & Events</h3>
          <p className="text-xs text-muted-foreground">
            Live user directory counts, active sessions, and recent authentication events.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRefresh} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {!analytics && loading && (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Loading authentication analytics...
          </CardContent>
        </Card>
      )}

      {analytics && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Registered Users</CardDescription>
                <CardTitle className="text-xl">{analytics.users.total}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Enabled: {analytics.users.enabled} • Disabled: {analytics.users.disabled}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Verified Emails</CardDescription>
                <CardTitle className="text-xl">{analytics.users.verifiedEmail}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Out of {analytics.users.total} registered users
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Sessions</CardDescription>
                <CardTitle className="text-xl">{analytics.activeSessionsCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Active SSO sessions
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Event Persistence</CardDescription>
                <CardTitle className="text-xl">
                  {analytics.eventsEnabled ? 'Enabled' : 'Unavailable'}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {analytics.eventsEnabled ? 'Showing recent realm events' : 'Realm eventsEnabled = false'}
              </CardContent>
            </Card>
          </div>

          {analytics.eventCounts && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Event Breakdown</CardTitle>
                <CardDescription>Counts across the latest authentication event window.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-5">
                <div>
                  <p className="text-xs text-muted-foreground">Logins</p>
                  <p className="font-mono font-semibold">{analytics.eventCounts.logins}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Failed Logins</p>
                  <p className="font-mono font-semibold">{analytics.eventCounts.loginErrors}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Registrations</p>
                  <p className="font-mono font-semibold">{analytics.eventCounts.registrations}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Password Resets</p>
                  <p className="font-mono font-semibold">{analytics.eventCounts.passwordResets}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">MFA Events</p>
                  <p className="font-mono font-semibold">{analytics.eventCounts.mfaEvents}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {analytics.eventsNote && (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <Badge variant="secondary">Unavailable</Badge>
              <span>{analytics.eventsNote}</span>
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Realm Events</CardTitle>
              <CardDescription>Sanitized event log without tokens or credentials.</CardDescription>
            </CardHeader>
            <CardContent>
              {analytics.recentEvents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No realm events recorded in the current window.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3">Timestamp</th>
                        <th className="py-2 pr-3">Event Type</th>
                        <th className="py-2 pr-3">Client</th>
                        <th className="py-2">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.recentEvents.map((ev, idx) => (
                        <tr key={idx} className="border-b border-border/50">
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {ev.time ? new Date(ev.time).toLocaleString() : '—'}
                          </td>
                          <td className="py-2 pr-3">
                            <Badge variant={ev.error ? 'warning' : 'secondary'}>{ev.type}</Badge>
                          </td>
                          <td className="py-2 pr-3 font-mono">{ev.clientId ?? '—'}</td>
                          <td className="py-2 font-mono text-destructive">{ev.error ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
