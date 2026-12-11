'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  History,
  KeyRound,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Table2,
  Trash2,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { BackupsPanel } from '@/components/dashboard/postgres-studio/backups-panel';
import { MetricsPanel } from '@/components/dashboard/postgres-studio/metrics-panel';
import { MetricChart } from '@/components/observability/metric-chart';
import { observabilityClient, type ResourceMetricsResponse } from '@/lib/observability-client';
import { QueryHistoryPanel } from '@/components/dashboard/postgres-studio/query-history';
import { SchemaExplorer } from '@/components/dashboard/postgres-studio/schema-explorer';
import { SqlEditor } from '@/components/dashboard/postgres-studio/sql-editor';
import { TableEditor } from '@/components/dashboard/postgres-studio/table-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  cleanupDatabaseBackups,
  createDatabaseBackup,
  deleteDatabase,
  deleteStudioSavedQuery,
  getDatabaseDetail,
  getStudioMetrics,
  getStudioSchema,
  listDatabaseBackups,
  listStudioQueryHistory,
  listStudioSavedQueries,
  refreshDatabaseStats,
  restoreDatabaseBackup,
  retrieveDatabaseCredentials,
  rotateDatabasePassword,
  updateDatabaseBackupPolicy,
  type DatabaseBackupItem,
  type DatabaseCredentialsResponse,
  type DatabaseDetail,
  type StudioMetricsResponse,
  type StudioQueryHistoryItem,
  type StudioSavedQueryItem,
  type StudioSchemaResponse,
  type StudioTableMeta,
} from '@/lib/database-client';
import { statusBadgeVariant } from '@/lib/resource-client';
import { formatBytes } from '@/lib/storage-client';

export default function DatabaseDetailPage() {
  const params = useParams<{ databaseId: string }>();
  const router = useRouter();
  const databaseId = params?.databaseId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [db, setDb] = React.useState<DatabaseDetail | null>(null);
  const [backups, setBackups] = React.useState<DatabaseBackupItem[]>([]);
  const [revealedCreds, setRevealedCreds] = React.useState<DatabaseCredentialsResponse | null>(null);
  const [copiedUri, setCopiedUri] = React.useState(false);

  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [confirmRotate, setConfirmRotate] = React.useState(false);
  const [restoreBackupId, setRestoreBackupId] = React.useState<string | null>(null);
  const [restoreName, setRestoreName] = React.useState('');
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [confirmName, setConfirmName] = React.useState('');

  type StudioTab =
    | 'overview'
    | 'table-editor'
    | 'sql-editor'
    | 'history'
    | 'backups'
    | 'metrics'
    | 'connection';
  const [activeTab, setActiveTab] = React.useState<StudioTab>('overview');

  const [schemaData, setSchemaData] = React.useState<StudioSchemaResponse | null>(null);
  const [schemaLoading, setSchemaLoading] = React.useState(false);
  const [selectedTable, setSelectedTable] = React.useState<StudioTableMeta | null>(null);
  const [showCreateWizard, setShowCreateWizard] = React.useState(false);

  const [sqlText, setSqlText] = React.useState(
    "SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;",
  );
  const [sqlMode, setSqlMode] = React.useState<'READ_ONLY' | 'WRITE'>('READ_ONLY');

  const [queryHistory, setQueryHistory] = React.useState<StudioQueryHistoryItem[]>([]);
  const [savedQueries, setSavedQueries] = React.useState<StudioSavedQueryItem[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);

  const [metrics, setMetrics] = React.useState<StudioMetricsResponse | null>(null);
  const [metricsLoading, setMetricsLoading] = React.useState(false);
  const [pgHistory, setPgHistory] = React.useState<ResourceMetricsResponse | null>(null);
  const [pgMetricKey, setPgMetricKey] = React.useState<'pg.active_connections' | 'pg.size_bytes' | 'pg.cache_hit_ratio_pct'>('pg.active_connections');
  const [pgHistoryError, setPgHistoryError] = React.useState<string | null>(null);

  const myRole = activeWorkspace?.role;
  const canReadCreds = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';
  const canManageAdmin = myRole === 'OWNER' || myRole === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !databaseId) return;
    try {
      const detail = await getDatabaseDetail(activeWorkspace.id, databaseId);
      setDb(detail);
      if (!detail.isSimulation) {
        const bList = await listDatabaseBackups(activeWorkspace.id, detail.id);
        setBackups(bList);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load database');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, databaseId]);

  React.useEffect(() => {
    setLoading(true);
    void loadAll();
  }, [loadAll]);

  const inFlight = db?.status === 'PROVISIONING' || db?.status === 'DELETING';
  React.useEffect(() => {
    if (!inFlight) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 1500);
    return () => clearInterval(timer);
  }, [inFlight, loadAll]);

  async function handleRefreshStats() {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      await refreshDatabaseStats(activeWorkspace.id, db.id);
      await loadAll();
      setNotice('Updated live database size and connection stats.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh stats');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevealCredentials() {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      const creds = await retrieveDatabaseCredentials(activeWorkspace.id, db.id);
      setRevealedCreds(creds);
      setNotice('One-time credentials retrieved. Copy them now — they cannot be viewed again without rotation.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retrieve credentials');
    } finally {
      setBusy(false);
    }
  }

  async function handleRotatePassword() {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      const res = await rotateDatabasePassword(activeWorkspace.id, db.id);
      setRevealedCreds(null);
      setConfirmRotate(false);
      setNotice(`Password rotated to v${res.credentialVersion}. Click "Reveal One-Time Password" to view.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password rotation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBackup() {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      await createDatabaseBackup(activeWorkspace.id, db.id);
      setNotice('Logical backup created with pg_dump.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackup(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !restoreBackupId || !restoreName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const restored = await restoreDatabaseBackup(activeWorkspace.id, restoreBackupId, {
        name: restoreName.trim(),
        storageMb: 256,
      });
      setRestoreBackupId(null);
      setRestoreName('');
      router.push(`/dashboard/databases/${restored.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackupById(backupId: string, name: string) {
    if (!activeWorkspace) return;
    setBusy(true);
    setError(null);
    try {
      const restored = await restoreDatabaseBackup(activeWorkspace.id, backupId, {
        name,
        storageMb: 256,
      });
      router.push(`/dashboard/databases/${restored.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateBackupPolicy(retentionDays: number, scheduleCron: string | null) {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      await updateDatabaseBackupPolicy(activeWorkspace.id, db.id, {
        backupRetentionDays: retentionDays,
        backupScheduleCron: scheduleCron,
      });
      setNotice('Backup retention and schedule policy updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update backup policy');
    } finally {
      setBusy(false);
    }
  }

  async function handleCleanupBackups() {
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cleanupDatabaseBackups(activeWorkspace.id, db.id);
      setNotice(`Cleaned up ${res.deletedCount} expired backup(s).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup cleanup failed');
    } finally {
      setBusy(false);
    }
  }

  const loadSchema = React.useCallback(async () => {
    if (!activeWorkspace || !db || db.status !== 'READY' || db.isSimulation) return;
    setSchemaLoading(true);
    try {
      const res = await getStudioSchema(activeWorkspace.id, db.id);
      setSchemaData(res);
      setSelectedTable((prev) => {
        if (!prev) return res.tables[0] ?? null;
        return res.tables.find((t) => t.schema === prev.schema && t.name === prev.name) ?? res.tables[0] ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to introspect schema');
    } finally {
      setSchemaLoading(false);
    }
  }, [activeWorkspace, db, pgMetricKey]);

  const loadHistory = React.useCallback(async () => {
    if (!activeWorkspace || !db || db.status !== 'READY' || db.isSimulation) return;
    setHistoryLoading(true);
    try {
      const [h, sq] = await Promise.all([
        listStudioQueryHistory(activeWorkspace.id, db.id),
        canReadCreds ? listStudioSavedQueries(activeWorkspace.id, db.id) : Promise.resolve([]),
      ]);
      setQueryHistory(h);
      setSavedQueries(sq);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load query history');
    } finally {
      setHistoryLoading(false);
    }
  }, [activeWorkspace, db, canReadCreds]);

  const loadMetrics = React.useCallback(async () => {
    if (!activeWorkspace || !db || db.status !== 'READY' || db.isSimulation) return;
    setMetricsLoading(true);
    try {
      const m = await getStudioMetrics(activeWorkspace.id, db.id);
      setMetrics(m);
      if (db.resourceId) {
        setPgHistoryError(null);
        const hist = await observabilityClient
          .getResourceMetrics(activeWorkspace.id, db.resourceId, { metricKey: pgMetricKey, rangeHours: 6 })
          .catch((e) => {
            setPgHistoryError(e instanceof Error ? e.message : 'Unable to load historical telemetry');
            return null;
          });
        setPgHistory(hist);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load database metrics');
    } finally {
      setMetricsLoading(false);
    }
  }, [activeWorkspace, db, pgMetricKey]);

  React.useEffect(() => {
    if (!db || db.status !== 'READY' || db.isSimulation) return;
    if (activeTab === 'table-editor' || activeTab === 'sql-editor') {
      if (!schemaData) void loadSchema();
    }
    if (activeTab === 'sql-editor' || activeTab === 'history') {
      void loadHistory();
    }
    if (activeTab === 'metrics') {
      void loadMetrics();
    }
  }, [activeTab, db, schemaData, loadSchema, loadHistory, loadMetrics]);

  async function handleDeleteSavedQuery(queryId: string) {
    if (!activeWorkspace || !db) return;
    try {
      await deleteStudioSavedQuery(activeWorkspace.id, db.id, queryId);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete saved query');
    }
  }

  async function handleDeleteDatabase(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !db) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDatabase(activeWorkspace.id, db.id, confirmName);
      setConfirmDelete(false);
      router.push('/dashboard/databases');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  function handleCopyUri() {
    const uri = revealedCreds?.connectionUri ?? db?.connectionInfo.connectionUriTemplate;
    if (!uri) return;
    void navigator.clipboard.writeText(uri);
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/dashboard/databases">
            <Button variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to Databases
            </Button>
          </Link>
          {db ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{db.name}</h1>
              <Badge variant={statusBadgeVariant(db.status)}>{db.status}</Badge>
              <Badge variant="default">PostgreSQL 17</Badge>
              <Badge variant="secondary">Local-only</Badge>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {db && canManageAdmin && db.status !== 'DELETED' && db.status !== 'DELETING' ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Delete Database
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {confirmDelete && db ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Confirm Database Deletion</CardTitle>
            <CardDescription>
              Type <strong>{db.name}</strong> (or <strong>{db.slug}</strong>) to permanently drop this database and its roles from the customer cluster. Existing backups are preserved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleDeleteDatabase} className="flex flex-wrap items-center gap-2">
              <Input
                placeholder={db.name}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                required
              />
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading || !db ? (
        <p className="text-sm text-muted-foreground">Loading database details...</p>
      ) : (
        <div className="space-y-6">
          {/* PostgreSQL Studio Tab Navigation */}
          <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
            {(
              [
                { id: 'overview', label: 'Overview', icon: LayoutGrid },
                { id: 'table-editor', label: 'Table Editor', icon: Table2 },
                { id: 'sql-editor', label: 'SQL Editor', icon: Code2 },
                { id: 'history', label: 'Query History', icon: History },
                { id: 'backups', label: 'Backups', icon: Archive },
                { id: 'metrics', label: 'Metrics', icon: Activity },
                { id: 'connection', label: 'Connection Settings', icon: KeyRound },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Database className="h-4 w-4" />
                      Size & Connection Statistics
                    </CardTitle>
                    <CardDescription>
                      {db.environment?.project?.name} / {db.environment?.name}
                    </CardDescription>
                  </div>
                  {db.status === 'READY' && !db.isSimulation ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRefreshStats()}
                      disabled={busy}
                    >
                      Measure Now
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid grid-cols-2 gap-3 rounded-lg border p-3">
                    <div>
                      <div className="text-xs text-muted-foreground">Observed Size</div>
                      <div className="font-medium">
                        {!db.lastMeasuredAt && db.observedSizeBytes === 0
                          ? 'Not measured'
                          : formatBytes(db.observedSizeBytes)}
                      </div>
                      {db.lastMeasuredAt ? (
                        <div className="text-[11px] text-muted-foreground">
                          Measured {new Date(db.lastMeasuredAt).toLocaleString()}
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Reserved Allocation</div>
                      <div className="font-medium">{formatBytes(db.allocatedBytes)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Active Connections</div>
                      <div className="font-medium">
                        {db.activeConnections} / {db.connectionLimit}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Credential Version</div>
                      <div className="font-medium">v{db.credentialVersion}</div>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{db.connectionInfo.isolationNotice}</p>
                  <p className="text-xs text-muted-foreground">{db.connectionInfo.quotaNotice}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">PostgreSQL Studio Quick Actions</CardTitle>
                  <CardDescription>
                    Manage schemas, browse rows, run bounded SQL, and inspect live metrics.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-2">
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('table-editor')}>
                    <Table2 className="mr-1.5 h-3.5 w-3.5" />
                    Open Table Editor
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('sql-editor')}>
                    <Code2 className="mr-1.5 h-3.5 w-3.5" />
                    Open SQL Editor
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('metrics')}>
                    <Activity className="mr-1.5 h-3.5 w-3.5" />
                    View Live Metrics
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('backups')}>
                    <Archive className="mr-1.5 h-3.5 w-3.5" />
                    Manage Backups
                  </Button>
                </CardContent>
              </Card>

              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-base">Operation History</CardTitle>
                </CardHeader>
                <CardContent>
                  {db.operations.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No operations recorded.</p>
                  ) : (
                    <div className="divide-y divide-border text-sm">
                      {db.operations.map((op) => (
                        <div
                          key={op.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{op.type}</span>
                            <Badge
                              variant={
                                op.status === 'SUCCEEDED'
                                  ? 'success'
                                  : op.status === 'FAILED'
                                    ? 'secondary'
                                    : 'warning'
                              }
                            >
                              {op.status}
                            </Badge>
                            {op.errorMessage ? (
                              <span className="text-xs text-destructive">{op.errorMessage}</span>
                            ) : null}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {new Date(op.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'table-editor' && (
            <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
              <SchemaExplorer
                schemaData={schemaData}
                loading={schemaLoading}
                selectedTableKey={
                  selectedTable ? `${selectedTable.schema}.${selectedTable.name}` : null
                }
                canWrite={canReadCreds}
                onSelectTable={(t) => {
                  setShowCreateWizard(false);
                  setSelectedTable(t);
                }}
                onRefresh={() => void loadSchema()}
                onOpenCreateTable={() => setShowCreateWizard(true)}
              />
              <TableEditor
                workspaceId={activeWorkspace!.id}
                databaseId={db.id}
                selectedTable={selectedTable}
                canWrite={canReadCreds}
                showCreateWizard={showCreateWizard}
                onCloseCreateWizard={() => setShowCreateWizard(false)}
                onSchemaChanged={() => void loadSchema()}
              />
            </div>
          )}

          {activeTab === 'sql-editor' && (
            <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
              <SchemaExplorer
                schemaData={schemaData}
                loading={schemaLoading}
                selectedTableKey={
                  selectedTable ? `${selectedTable.schema}.${selectedTable.name}` : null
                }
                canWrite={canReadCreds}
                onSelectTable={(t) => {
                  setSelectedTable(t);
                  setSqlText(`SELECT * FROM "${t.schema}"."${t.name}" LIMIT 50;`);
                }}
                onRefresh={() => void loadSchema()}
                onOpenCreateTable={() => {
                  setActiveTab('table-editor');
                  setShowCreateWizard(true);
                }}
              />
              <SqlEditor
                workspaceId={activeWorkspace!.id}
                databaseId={db.id}
                canWrite={canReadCreds}
                sqlText={sqlText}
                mode={sqlMode}
                savedQueries={savedQueries}
                onSqlChange={setSqlText}
                onModeChange={setSqlMode}
                onExecuted={() => void loadHistory()}
                onSavedQueriesChanged={() => void loadHistory()}
              />
            </div>
          )}

          {activeTab === 'history' && (
            <QueryHistoryPanel
              history={queryHistory}
              savedQueries={savedQueries}
              loading={historyLoading}
              canWrite={canReadCreds}
              onRefresh={() => void loadHistory()}
              onLoadSavedQuery={(q) => {
                setSqlText(q.sqlText);
                setSqlMode(q.mode);
                setActiveTab('sql-editor');
              }}
              onDeleteSavedQuery={(id) => void handleDeleteSavedQuery(id)}
            />
          )}

          {activeTab === 'backups' && (
            <BackupsPanel
              backups={backups}
              canManageAdmin={canManageAdmin}
              busy={busy}
              isSimulation={db.isSimulation}
              onCreateBackup={() => void handleCreateBackup()}
              onCleanupBackups={() => void handleCleanupBackups()}
              onUpdatePolicy={(days, cron) => void handleUpdateBackupPolicy(days, cron)}
              onRestoreBackup={(bId, name) => void handleRestoreBackupById(bId, name)}
              onVerifyBackup={(bId) => {
                if (!activeWorkspace) return;
                void (async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await fetch(
                      `/api/v1/workspaces/${activeWorkspace.id}/databases/backups/${bId}/verify`,
                      { method: 'POST', credentials: 'include' },
                    );
                    const data = (await res.json().catch(() => ({}))) as { sha256?: string; message?: string };
                    if (!res.ok) throw new Error(data.message || 'Verification failed');
                    setNotice(`Backup ${bId} SHA-256 verified (${data.sha256?.slice(0, 16)}…).`);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Verification failed');
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
              onDownloadBackup={(bId) => {
                if (!activeWorkspace) return;
                window.open(
                  `/api/v1/workspaces/${activeWorkspace.id}/databases/backups/${bId}/download`,
                  '_blank',
                );
              }}
              onDeleteBackup={(bId) => {
                if (!activeWorkspace) return;
                void (async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await fetch(
                      `/api/v1/workspaces/${activeWorkspace.id}/databases/backups/${bId}?force=true`,
                      { method: 'DELETE', credentials: 'include' },
                    );
                    const data = (await res.json().catch(() => ({}))) as { message?: string };
                    if (!res.ok) throw new Error(data.message || 'Delete failed');
                    setNotice(`Deleted backup ${bId}.`);
                    setBackups(await listDatabaseBackups(activeWorkspace.id, databaseId));
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Delete failed');
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            />
          )}

          {activeTab === 'metrics' && (
            <div className="space-y-4">
              <MetricsPanel
                metrics={metrics}
                loading={metricsLoading}
                onRefresh={() => void loadMetrics()}
              />
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">Historical Database Metrics (6h)</CardTitle>
                      <CardDescription>
                        {pgHistory?.stats.lastCollectedAt
                          ? `Last collected ${new Date(pgHistory.stats.lastCollectedAt).toLocaleTimeString()}`
                          : metricsLoading
                            ? 'Loading telemetry...'
                            : 'No telemetry samples collected yet'}
                      </CardDescription>
                    </div>
                    <select
                      aria-label="Select PostgreSQL historical metric"
                      className="h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
                      value={pgMetricKey}
                      onChange={(e) => setPgMetricKey(e.target.value as typeof pgMetricKey)}
                    >
                      <option value="pg.active_connections">Active Connections</option>
                      <option value="pg.size_bytes">Database Size (bytes)</option>
                      <option value="pg.cache_hit_ratio_pct">Cache Hit Ratio (%)</option>
                    </select>
                  </div>
                </CardHeader>
                <CardContent>
                  {pgHistoryError ? (
                    <p className="text-xs text-[var(--destructive)]">{pgHistoryError}</p>
                  ) : (
                    <MetricChart series={pgHistory?.series ?? []} unit={pgHistory?.unit ?? null} />
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'connection' && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="h-4 w-4" />
                  Connection Information & Credentials
                </CardTitle>
                <CardDescription>{db.connectionInfo.transportNotice}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">Host (Local-only)</span>
                    <div className="font-mono">{db.host}</div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Port</span>
                    <div className="font-mono">{db.port}</div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Database</span>
                    <div className="font-mono">{db.physicalDatabase ?? 'Pending'}</div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Username</span>
                    <div className="font-mono">{db.username ?? 'Pending'}</div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Connection URI</span>
                    <Button variant="ghost" size="sm" onClick={handleCopyUri}>
                      <Copy className="mr-1 h-3 w-3" />
                      {copiedUri ? 'Copied' : 'Copy URI'}
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-md bg-muted p-2.5 text-xs">
                    {revealedCreds?.connectionUri ??
                      db.connectionInfo.connectionUriTemplate ??
                      'Pending provisioning...'}
                  </pre>
                </div>

                {revealedCreds ? (
                  <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                    <strong>One-time Password (v{revealedCreds.credentialVersion}):</strong>{' '}
                    <code className="font-mono">{revealedCreds.password}</code>
                    <div className="mt-1 text-muted-foreground">
                      Store this password securely. It is not stored in plaintext and cannot be retrieved again unless rotated.
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  {canReadCreds && db.hasPendingCredentialDelivery && !revealedCreds ? (
                    <Button size="sm" onClick={() => void handleRevealCredentials()} disabled={busy}>
                      <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                      Reveal One-Time Password
                    </Button>
                  ) : null}
                  {canManageAdmin && db.status === 'READY' ? (
                    confirmRotate ? (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleRotatePassword()}
                          disabled={busy}
                        >
                          Confirm Rotate
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmRotate(false)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmRotate(true)}
                        disabled={busy}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        Rotate Password
                      </Button>
                    )
                  ) : null}
                </div>

                <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
{`# psql
psql "postgresql://${db.username ?? 'user'}:<PASSWORD>@${db.host}:${db.port}/${db.physicalDatabase ?? 'db'}?sslmode=disable"

# Node.js pg / Prisma
DATABASE_URL="postgresql://${db.username ?? 'user'}:<PASSWORD>@${db.host}:${db.port}/${db.physicalDatabase ?? 'db'}?sslmode=disable"`}
                </pre>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
