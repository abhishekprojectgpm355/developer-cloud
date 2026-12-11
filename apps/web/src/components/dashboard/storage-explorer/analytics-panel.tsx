'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes, type StorageAnalyticsResponse } from '@/lib/storage-client';

interface AnalyticsPanelProps {
  analytics: StorageAnalyticsResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function StorageAnalyticsPanel({ analytics, loading, onRefresh }: AnalyticsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-foreground">Storage Usage & Analytics</h3>
          <p className="text-xs text-muted-foreground">
            Live bucket accounting, type distribution, and largest objects.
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
            Loading storage analytics...
          </CardContent>
        </Card>
      )}

      {analytics && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Stored Bytes (Observed)</CardDescription>
                <CardTitle className="text-xl">{formatBytes(analytics.usedBytes)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {analytics.objectCount} object{analytics.objectCount === 1 ? '' : 's'}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Reserved Quota</CardDescription>
                <CardTitle className="text-xl">{formatBytes(analytics.allocatedBytes)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                In-flight reserved: {formatBytes(analytics.reservedBytes)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Remaining Capacity</CardDescription>
                <CardTitle className="text-xl">{formatBytes(analytics.availableBytes)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Enforced server-side before upload
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Share Links</CardDescription>
                <CardTitle className="text-xl">{analytics.activeShareLinksCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Expiring download-only tokens
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">File Type Distribution</CardTitle>
                <CardDescription>Grouped by MIME category across stored objects.</CardDescription>
              </CardHeader>
              <CardContent>
                {analytics.typeDistribution.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No objects stored yet.</p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {analytics.typeDistribution.map((cat) => (
                      <div
                        key={cat.category}
                        className="flex items-center justify-between rounded border border-border px-3 py-2"
                      >
                        <div>
                          <div className="font-medium text-foreground">{cat.category}</div>
                          <div className="text-muted-foreground">
                            {cat.count} file{cat.count === 1 ? '' : 's'}
                          </div>
                        </div>
                        <div className="font-mono font-semibold">{formatBytes(cat.bytes)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Largest Objects</CardTitle>
                <CardDescription>Top objects ordered by stored byte size.</CardDescription>
              </CardHeader>
              <CardContent>
                {analytics.largestObjects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No objects stored yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-1.5 pr-3">Object Key</th>
                          <th className="py-1.5 pr-3">Type</th>
                          <th className="py-1.5">Size</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.largestObjects.map((o) => (
                          <tr key={o.key} className="border-b border-border/50">
                            <td className="max-w-[220px] truncate py-1.5 pr-3 font-mono" title={o.key}>
                              {o.key}
                            </td>
                            <td className="py-1.5 pr-3 text-muted-foreground">{o.contentType}</td>
                            <td className="py-1.5 font-mono">{formatBytes(o.sizeBytes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <Badge variant="secondary">Note</Badge>
            <span>{analytics.bandwidthNote}</span>
          </div>
        </>
      )}
    </div>
  );
}
