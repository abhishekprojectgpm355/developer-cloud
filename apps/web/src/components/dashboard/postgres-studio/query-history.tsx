'use client';

import * as React from 'react';
import { Bookmark, RefreshCw, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { StudioQueryHistoryItem, StudioSavedQueryItem } from '@/lib/database-client';

interface QueryHistoryPanelProps {
  history: StudioQueryHistoryItem[];
  savedQueries: StudioSavedQueryItem[];
  loading: boolean;
  canWrite: boolean;
  onRefresh: () => void;
  onLoadSavedQuery: (q: StudioSavedQueryItem) => void;
  onDeleteSavedQuery: (id: string) => void;
}

export function QueryHistoryPanel({
  history,
  savedQueries,
  loading,
  canWrite,
  onRefresh,
  onLoadSavedQuery,
  onDeleteSavedQuery,
}: QueryHistoryPanelProps) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Execution History</CardTitle>
            <CardDescription>
              Bounded audit metadata for the last 100 SQL runs. Raw SQL and result rows are never stored here.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No SQL executions recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-4">Timestamp</th>
                    <th className="py-2 pr-4">Mode</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Duration</th>
                    <th className="py-2 pr-4">Rows</th>
                    <th className="py-2">Error Code</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id} className="border-b border-border/50">
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 pr-4">
                        <Badge variant="secondary">{item.mode}</Badge>
                      </td>
                      <td className="py-2 pr-4">
                        <Badge
                          variant={
                            item.status === 'SUCCEEDED'
                              ? 'success'
                              : item.status === 'CANCELLED'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {item.status}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4 font-mono">{item.durationMs} ms</td>
                      <td className="py-2 pr-4 font-mono">{item.rowCount}</td>
                      <td className="py-2 font-mono text-muted-foreground">
                        {item.errorCode ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bookmark className="h-4 w-4 text-primary" />
              Saved Queries
            </CardTitle>
            <CardDescription>
              Explicitly saved workspace queries. Do not save secrets or sensitive personal data in query text.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {savedQueries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No saved queries yet. Save a query from the SQL Editor tab.
              </p>
            ) : (
              savedQueries.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{q.name}</span>
                      <Badge variant="secondary">{q.mode}</Badge>
                    </div>
                    {q.description && (
                      <p className="text-xs text-muted-foreground">{q.description}</p>
                    )}
                    <pre className="max-w-2xl overflow-x-auto rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-foreground">
                      {q.sqlText}
                    </pre>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onLoadSavedQuery(q)}
                    >
                      Open in Editor
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => onDeleteSavedQuery(q.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
