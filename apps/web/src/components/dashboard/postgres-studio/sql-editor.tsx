'use client';

import * as React from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  Play,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  cancelStudioSql,
  createStudioSavedQuery,
  executeStudioSql,
  exportStudioCsv,
  type StudioSavedQueryItem,
  type StudioSqlExecuteResponse,
} from '@/lib/database-client';

interface SqlEditorProps {
  workspaceId: string;
  databaseId: string;
  canWrite: boolean;
  sqlText: string;
  mode: 'READ_ONLY' | 'WRITE';
  savedQueries: StudioSavedQueryItem[];
  onSqlChange: (sql: string) => void;
  onModeChange: (mode: 'READ_ONLY' | 'WRITE') => void;
  onExecuted: () => void;
  onSavedQueriesChanged: () => void;
}

export function SqlEditor({
  workspaceId,
  databaseId,
  canWrite,
  sqlText,
  mode,
  savedQueries,
  onSqlChange,
  onModeChange,
  onExecuted,
  onSavedQueriesChanged,
}: SqlEditorProps) {
  const [confirmWrite, setConfirmWrite] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [activeRunId, setActiveRunId] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<StudioSqlExecuteResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [showSave, setShowSave] = React.useState(false);
  const [saveName, setSaveName] = React.useState('');
  const [saveDesc, setSaveDesc] = React.useState('');

  if (!canWrite) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          SQL execution requires OWNER, ADMIN, or DEVELOPER workspace role. VIEWER members can inspect schema metadata, metrics, and query history metadata only.
        </CardContent>
      </Card>
    );
  }

  async function handleRun() {
    if (!sqlText.trim()) return;
    if (mode === 'WRITE' && !confirmWrite) {
      setError('Check the explicit write-mode confirmation box before running a WRITE query.');
      return;
    }

    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    setActiveRunId(runId);
    setRunning(true);
    setError(null);
    try {
      const res = await executeStudioSql(workspaceId, databaseId, {
        sql: sqlText,
        mode,
        confirmWrite: mode === 'WRITE' ? confirmWrite : false,
        runId,
      });
      setResult(res);
      onExecuted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SQL execution failed');
      onExecuted();
    } finally {
      setRunning(false);
      setActiveRunId(null);
    }
  }

  async function handleCancel() {
    if (!activeRunId) return;
    try {
      await cancelStudioSql(workspaceId, databaseId, activeRunId);
    } catch {
      // ignore cancel errors
    }
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(sqlText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleExportCsv() {
    try {
      const res = await exportStudioCsv(workspaceId, databaseId, { sql: sqlText });
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  }

  async function handleSaveQuery(e: React.FormEvent) {
    e.preventDefault();
    if (!saveName.trim() || !sqlText.trim()) return;
    try {
      await createStudioSavedQuery(workspaceId, databaseId, {
        name: saveName.trim(),
        description: saveDesc.trim() || undefined,
        sqlText,
        mode,
      });
      setSaveName('');
      setSaveDesc('');
      setShowSave(false);
      onSavedQueriesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save query');
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">SQL Editor</CardTitle>
              <CardDescription>
                Runs under your database&apos;s isolated Studio role with 10s statement timeout and 500-row cap.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-md border border-border p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('READ_ONLY');
                    setConfirmWrite(false);
                  }}
                  className={`rounded px-2.5 py-1 font-medium ${
                    mode === 'READ_ONLY'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Read-Only
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('WRITE')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    mode === 'WRITE'
                      ? 'bg-amber-600 text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Write Mode
                </button>
              </div>
              {savedQueries.length > 0 && (
                <select
                  aria-label="Load saved query"
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  defaultValue=""
                  onChange={(e) => {
                    const found = savedQueries.find((q) => q.id === e.target.value);
                    if (found) {
                      onSqlChange(found.sqlText);
                      onModeChange(found.mode);
                      setConfirmWrite(false);
                    }
                  }}
                >
                  <option value="" disabled>
                    Saved queries ({savedQueries.length})
                  </option>
                  {savedQueries.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name} ({q.mode})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {mode === 'WRITE' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Write mode allows INSERT, UPDATE, DELETE, and DDL inside a bounded transaction.
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={confirmWrite}
                  onChange={(e) => setConfirmWrite(e.target.checked)}
                />
                I confirm write execution
              </label>
            </div>
          )}

          <textarea
            value={sqlText}
            onChange={(e) => onSqlChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleRun();
              }
            }}
            rows={7}
            spellCheck={false}
            placeholder="SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = 'public';"
            className="w-full rounded-md border border-border bg-muted/30 p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={handleRun} disabled={running}>
                <Play className="mr-1.5 h-3.5 w-3.5" />
                {running ? 'Running...' : 'Run Query'}
              </Button>
              {running && (
                <Button type="button" size="sm" variant="destructive" onClick={handleCancel}>
                  <Square className="mr-1.5 h-3.5 w-3.5" />
                  Cancel
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={handleCopy}>
                {copied ? (
                  <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                )}
                {copied ? 'Copied' : 'Copy SQL'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowSave((v) => !v)}
              >
                <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" />
                Save
              </Button>
            </div>
            {result && result.rows.length > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={handleExportCsv}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
          </div>

          {showSave && (
            <form
              onSubmit={handleSaveQuery}
              className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-3"
            >
              <div>
                <Label className="text-xs">Query Name</Label>
                <Input
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Active users count"
                  required
                />
              </div>
              <div>
                <Label className="text-xs">Description (optional)</Label>
                <Input
                  value={saveDesc}
                  onChange={(e) => setSaveDesc(e.target.value)}
                  placeholder="Avoid saving secrets in SQL"
                />
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit" size="sm">
                  Save Query
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowSave(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="font-mono whitespace-pre-wrap">{error}</span>
        </div>
      )}

      {result && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="secondary">{result.command}</Badge>
              <Badge variant="secondary">{result.mode}</Badge>
              <span className="text-muted-foreground">
                {result.returnedRowCount} row{result.returnedRowCount === 1 ? '' : 's'} in{' '}
                <strong className="text-foreground">{result.durationMs} ms</strong>
              </span>
              {result.truncated && (
                <Badge variant="warning">Result truncated to server limit</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {result.fields.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Command completed ({result.command}, {result.rowCount} row(s) affected).
              </p>
            ) : result.rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">Query returned 0 rows.</p>
            ) : (
              <div className="max-h-[420px] overflow-auto rounded border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-muted">
                    <tr className="border-b border-border text-muted-foreground">
                      {result.fields.map((f) => (
                        <th key={f.name} className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                          {f.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, idx) => (
                      <tr key={idx} className="border-b border-border/50 hover:bg-muted/30">
                        {result.fields.map((f) => {
                          const val = row[f.name];
                          return (
                            <td
                              key={f.name}
                              className="max-w-[280px] truncate px-3 py-1.5 font-mono"
                              title={
                                val === null
                                  ? 'NULL'
                                  : typeof val === 'object'
                                    ? JSON.stringify(val)
                                    : String(val)
                              }
                            >
                              {val === null ? (
                                <span className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                                  NULL
                                </span>
                              ) : typeof val === 'object' ? (
                                <span className="text-sky-600 dark:text-sky-400">
                                  {JSON.stringify(val)}
                                </span>
                              ) : (
                                String(val)
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
