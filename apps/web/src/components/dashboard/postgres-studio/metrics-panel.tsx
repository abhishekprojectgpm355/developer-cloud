'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { StudioMetricsResponse } from '@/lib/database-client';
import { formatBytes } from '@/lib/storage-client';

interface MetricsPanelProps {
  metrics: StudioMetricsResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function MetricsPanel({ metrics, loading, onRefresh }: MetricsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-foreground">Database Metrics</h3>
          <p className="text-xs text-muted-foreground">
            Live statistics from pg_stat_database and pg_stat_user_tables.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {!metrics && loading && (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Loading PostgreSQL metrics...
          </CardContent>
        </Card>
      )}

      {metrics && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Database Size</CardDescription>
                <CardTitle className="text-xl">{formatBytes(metrics.sizeBytes)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Allocated quota: {formatBytes(metrics.allocatedBytes)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Connections</CardDescription>
                <CardTitle className="text-xl">
                  {metrics.activeConnections} / {metrics.connectionLimit}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Cluster role connection limit enforced
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Cache Hit Ratio</CardDescription>
                <CardTitle className="text-xl">{metrics.cacheHitRatio}%</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Shared buffer hit efficiency
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Transactions</CardDescription>
                <CardTitle className="text-xl">
                  {metrics.transactions.committed.toLocaleString()}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Rolled back: {metrics.transactions.rolledBack.toLocaleString()}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tuple Activity</CardTitle>
              <CardDescription>Cumulative row operations recorded on this database.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-5">
              <div>
                <p className="text-xs text-muted-foreground">Returned</p>
                <p className="font-mono font-semibold">{metrics.tuples.returned.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Fetched</p>
                <p className="font-mono font-semibold">{metrics.tuples.fetched.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Inserted</p>
                <p className="font-mono font-semibold">{metrics.tuples.inserted.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Updated</p>
                <p className="font-mono font-semibold">{metrics.tuples.updated.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Deleted</p>
                <p className="font-mono font-semibold">{metrics.tuples.deleted.toLocaleString()}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Largest Tables</CardTitle>
              <CardDescription>Top tables ordered by total relation size.</CardDescription>
            </CardHeader>
            <CardContent>
              {metrics.tableSizes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No user tables in this database yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-4">Table</th>
                        <th className="py-2 pr-4">Total Size</th>
                        <th className="py-2 pr-4">Live Tuples</th>
                        <th className="py-2">Dead Tuples</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.tableSizes.map((t) => (
                        <tr key={`${t.schema}.${t.table}`} className="border-b border-border/50">
                          <td className="py-2 pr-4 font-mono font-medium">
                            {t.schema}.{t.table}
                          </td>
                          <td className="py-2 pr-4">{formatBytes(t.sizeBytes)}</td>
                          <td className="py-2 pr-4 font-mono">{t.liveRows.toLocaleString()}</td>
                          <td className="py-2 font-mono">{t.deadRows.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {metrics.queryStatsNote && (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <Badge variant="secondary">Info</Badge>
              <span>{metrics.queryStatsNote}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
