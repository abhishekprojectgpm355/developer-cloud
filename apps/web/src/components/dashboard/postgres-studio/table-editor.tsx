'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  alterStudioTable,
  browseStudioTableRows,
  createStudioTable,
  deleteStudioTableRow,
  exportStudioCsv,
  importStudioCsv,
  insertStudioTableRow,
  updateStudioTableRow,
  type StudioBrowseResponse,
  type StudioTableMeta,
} from '@/lib/database-client';

const PG_TYPES = [
  'integer',
  'bigint',
  'text',
  'varchar(255)',
  'varchar(100)',
  'boolean',
  'numeric',
  'double precision',
  'date',
  'timestamp',
  'timestamptz',
  'uuid',
  'jsonb',
  'json',
];

const DEFAULT_KINDS = [
  { value: 'NONE', label: 'None' },
  { value: 'NULL', label: 'NULL' },
  { value: 'NOW', label: 'now()' },
  { value: 'CURRENT_DATE', label: 'CURRENT_DATE' },
  { value: 'UUID_GEN', label: 'gen_random_uuid()' },
  { value: 'TRUE', label: 'true' },
  { value: 'FALSE', label: 'false' },
  { value: 'LITERAL', label: 'Literal string' },
];

interface TableEditorProps {
  workspaceId: string;
  databaseId: string;
  selectedTable: StudioTableMeta | null;
  canWrite: boolean;
  showCreateWizard: boolean;
  onCloseCreateWizard: () => void;
  onSchemaChanged: () => void;
}

export function TableEditor({
  workspaceId,
  databaseId,
  selectedTable,
  canWrite,
  showCreateWizard,
  onCloseCreateWizard,
  onSchemaChanged,
}: TableEditorProps) {
  const [browseData, setBrowseData] = React.useState<StudioBrowseResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [sortBy, setSortBy] = React.useState('');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc');
  const [search, setSearch] = React.useState('');
  const [filterCol, setFilterCol] = React.useState('');
  const [filterOp, setFilterOp] = React.useState('contains');
  const [filterVal, setFilterVal] = React.useState('');

  // Row modals
  const [insertValues, setInsertValues] = React.useState<Record<string, string> | null>(null);
  const [editTarget, setEditTarget] = React.useState<{
    key: Record<string, unknown>;
    values: Record<string, string>;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<Record<string, unknown> | null>(null);

  // CSV Import panel
  const [showCsvImport, setShowCsvImport] = React.useState(false);
  const [csvText, setCsvText] = React.useState('');
  const [csvMapping, setCsvMapping] = React.useState<Record<string, string>>({});
  const [csvPreview, setCsvPreview] = React.useState<{
    headers?: string[];
    tableColumns?: Array<{ name: string; dataType: string; nullable: boolean }>;
    mapping: Record<string, string>;
    totalRows?: number;
    sampleRows?: string[][];
    validationErrors?: Array<{ row: number; column: string; message: string }>;
    valid?: boolean;
  } | null>(null);

  // Alter Table panel
  const [showAlter, setShowAlter] = React.useState(false);
  const [alterAction, setAlterAction] = React.useState<'ADD_COLUMN' | 'DROP_COLUMN' | 'DROP_TABLE'>('ADD_COLUMN');
  const [alterColName, setAlterColName] = React.useState('');
  const [alterColType, setAlterColType] = React.useState('text');
  const [alterConfirmDestructive, setAlterConfirmDestructive] = React.useState(false);
  const [alterConfirmTableName, setAlterConfirmTableName] = React.useState('');

  // Create Table Wizard
  const [newTableName, setNewTableName] = React.useState('');
  const [newCols, setNewCols] = React.useState([
    {
      name: 'id',
      type: 'integer',
      nullable: false,
      primaryKey: true,
      unique: false,
      identity: true,
      defaultKind: 'NONE',
      defaultLiteral: '',
    },
    {
      name: 'title',
      type: 'text',
      nullable: false,
      primaryKey: false,
      unique: false,
      identity: false,
      defaultKind: 'NONE',
      defaultLiteral: '',
    },
  ]);
  const [createSqlPreview, setCreateSqlPreview] = React.useState<string | null>(null);
  const [confirmCreateSchema, setConfirmCreateSchema] = React.useState(false);

  const loadRows = React.useCallback(async () => {
    if (!selectedTable || !canWrite) return;
    setLoading(true);
    setError(null);
    try {
      const res = await browseStudioTableRows(
        workspaceId,
        databaseId,
        selectedTable.schema,
        selectedTable.name,
        {
          page,
          pageSize,
          sortBy: sortBy || undefined,
          sortDir,
          filterCol: filterCol || undefined,
          filterOp: filterCol ? filterOp : undefined,
          filterVal: filterCol ? filterVal : undefined,
          search: search || undefined,
        },
      );
      setBrowseData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load table rows');
    } finally {
      setLoading(false);
    }
  }, [
    workspaceId,
    databaseId,
    selectedTable,
    canWrite,
    page,
    pageSize,
    sortBy,
    sortDir,
    filterCol,
    filterOp,
    filterVal,
    search,
  ]);

  React.useEffect(() => {
    setPage(1);
    setSortBy('');
    setFilterCol('');
    setFilterVal('');
    setSearch('');
    setBrowseData(null);
    setInsertValues(null);
    setEditTarget(null);
    setDeleteTarget(null);
    setShowCsvImport(false);
    setShowAlter(false);
  }, [selectedTable?.schema, selectedTable?.name]);

  React.useEffect(() => {
    void loadRows();
  }, [loadRows]);

  async function handlePreviewCreateTable() {
    setError(null);
    try {
      const res = await createStudioTable(workspaceId, databaseId, {
        schema: 'public',
        tableName: newTableName.trim(),
        columns: newCols,
        previewOnly: true,
      });
      setCreateSqlPreview(res.sqlPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate SQL preview');
    }
  }

  async function handleExecuteCreateTable() {
    if (!confirmCreateSchema) {
      setError('Check the confirmation box to execute CREATE TABLE.');
      return;
    }
    setError(null);
    try {
      await createStudioTable(workspaceId, databaseId, {
        schema: 'public',
        tableName: newTableName.trim(),
        columns: newCols,
        previewOnly: false,
        confirmSchemaChange: true,
      });
      setNotice(`Table "${newTableName.trim()}" created.`);
      setNewTableName('');
      setCreateSqlPreview(null);
      setConfirmCreateSchema(false);
      onCloseCreateWizard();
      onSchemaChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create table');
    }
  }

  if (showCreateWizard) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Visual Table Creation Wizard</CardTitle>
            <CardDescription>
              Define columns, constraints, and preview the exact PostgreSQL DDL before execution.
            </CardDescription>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onCloseCreateWizard}>
            Close
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="max-w-sm space-y-1">
            <Label className="text-xs">Table Name (schema: public)</Label>
            <Input
              value={newTableName}
              onChange={(e) => setNewTableName(e.target.value)}
              placeholder="e.g. study_tasks"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Columns</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setNewCols((prev) => [
                    ...prev,
                    {
                      name: '',
                      type: 'text',
                      nullable: true,
                      primaryKey: false,
                      unique: false,
                      identity: false,
                      defaultKind: 'NONE',
                      defaultLiteral: '',
                    },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add Column
              </Button>
            </div>
            <div className="space-y-2">
              {newCols.map((col, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 rounded-md border border-border p-2.5 text-xs sm:grid-cols-6"
                >
                  <Input
                    value={col.name}
                    onChange={(e) =>
                      setNewCols((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c)),
                      )
                    }
                    placeholder="column_name"
                    className="h-8 font-mono text-xs"
                  />
                  <select
                    value={col.type}
                    onChange={(e) =>
                      setNewCols((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, type: e.target.value } : c)),
                      )
                    }
                    className="h-8 rounded border border-border bg-background px-2 font-mono text-xs"
                  >
                    {PG_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={col.defaultKind}
                    onChange={(e) =>
                      setNewCols((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, defaultKind: e.target.value } : c,
                        ),
                      )
                    }
                    className="h-8 rounded border border-border bg-background px-2 text-xs"
                  >
                    {DEFAULT_KINDS.map((d) => (
                      <option key={d.value} value={d.value}>
                        Default: {d.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={col.primaryKey}
                        onChange={(e) =>
                          setNewCols((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, primaryKey: e.target.checked } : c,
                            ),
                          )
                        }
                      />
                      PK
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={!col.nullable}
                        onChange={(e) =>
                          setNewCols((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, nullable: !e.target.checked } : c,
                            ),
                          )
                        }
                      />
                      NOT NULL
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={col.unique}
                        onChange={(e) =>
                          setNewCols((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, unique: e.target.checked } : c,
                            ),
                          )
                        }
                      />
                      Unique
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={col.identity}
                        onChange={(e) =>
                          setNewCols((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, identity: e.target.checked } : c,
                            ),
                          )
                        }
                      />
                      Identity
                    </label>
                  </div>
                  <div className="flex items-center justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-destructive"
                      disabled={newCols.length <= 1}
                      onClick={() =>
                        setNewCols((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {col.defaultKind === 'LITERAL' && (
                    <Input
                      value={col.defaultLiteral}
                      onChange={(e) =>
                        setNewCols((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, defaultLiteral: e.target.value } : c,
                          ),
                        )
                      }
                      placeholder="Literal default value"
                      className="h-7 font-mono text-xs sm:col-span-6"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={handlePreviewCreateTable}>
              Generate SQL Preview
            </Button>
          </div>

          {createSqlPreview && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs font-semibold">SQL Preview</p>
              <pre className="overflow-x-auto rounded bg-background p-2.5 font-mono text-xs">
                {createSqlPreview}
              </pre>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={confirmCreateSchema}
                  onChange={(e) => setConfirmCreateSchema(e.target.checked)}
                />
                I confirm executing this schema change on the customer database
              </label>
              <Button type="button" size="sm" onClick={handleExecuteCreateTable}>
                Create Table
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  if (!canWrite) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Table row browsing and data editing require OWNER, ADMIN, or DEVELOPER workspace role. VIEWER members can inspect schema structure in the Schema Explorer.
        </CardContent>
      </Card>
    );
  }

  if (!selectedTable) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Select a table or view from the Schema Explorer to browse rows, filter, edit records, or import/export CSV.
        </CardContent>
      </Card>
    );
  }

  const meta = browseData?.meta ?? selectedTable;
  const totalPages = Math.max(1, Math.ceil((browseData?.totalRows ?? 0) / pageSize));

  function buildRowKey(row: Record<string, unknown>): Record<string, unknown> {
    const key: Record<string, unknown> = {};
    for (const pk of meta.primaryKeyColumns) {
      key[pk] = row[pk];
    }
    return key;
  }

  async function handleInsertSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!insertValues) return;
    setError(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const col of meta.columns) {
        const raw = insertValues[col.name];
        if (raw !== undefined && raw !== '') {
          payload[col.name] = raw;
        }
      }
      await insertStudioTableRow(workspaceId, databaseId, meta.schema, meta.name, payload);
      setInsertValues(null);
      setNotice('Row inserted.');
      void loadRows();
      onSchemaChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to insert row');
    }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const col of meta.columns) {
        if (meta.primaryKeyColumns.includes(col.name)) continue;
        const raw = editTarget.values[col.name];
        payload[col.name] = raw === '__NULL__' ? null : raw;
      }
      await updateStudioTableRow(
        workspaceId,
        databaseId,
        meta.schema,
        meta.name,
        editTarget.key,
        payload,
      );
      setEditTarget(null);
      setNotice('Row updated.');
      void loadRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update row');
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setError(null);
    try {
      await deleteStudioTableRow(workspaceId, databaseId, meta.schema, meta.name, deleteTarget);
      setDeleteTarget(null);
      setNotice('Row deleted.');
      void loadRows();
      onSchemaChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete row');
    }
  }

  async function handleExportTableCsv() {
    setError(null);
    try {
      const res = await exportStudioCsv(workspaceId, databaseId, {
        schema: meta.schema,
        table: meta.name,
      });
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${res.rowCount} row(s) to ${res.filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  }

  async function handleCsvPreview() {
    setError(null);
    try {
      const res = await importStudioCsv(workspaceId, databaseId, {
        schema: meta.schema,
        table: meta.name,
        csvText,
        columnMapping: Object.keys(csvMapping).length > 0 ? csvMapping : undefined,
        previewOnly: true,
      });
      setCsvPreview(res);
      setCsvMapping(res.mapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV preview failed');
    }
  }

  async function handleCsvImportExecute() {
    setError(null);
    try {
      const res = await importStudioCsv(workspaceId, databaseId, {
        schema: meta.schema,
        table: meta.name,
        csvText,
        columnMapping: csvMapping,
        previewOnly: false,
      });
      setNotice(`Imported ${res.importedRows ?? 0} row(s) transactionally.`);
      setShowCsvImport(false);
      setCsvText('');
      setCsvPreview(null);
      void loadRows();
      onSchemaChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed');
    }
  }

  async function handleAlterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await alterStudioTable(workspaceId, databaseId, meta.schema, meta.name, {
        action: alterAction,
        columnName: alterColName || undefined,
        columnType: alterAction === 'ADD_COLUMN' ? alterColType : undefined,
        confirmSchemaChange: true,
        confirmDestructive: alterConfirmDestructive,
        confirmTableName: alterConfirmTableName || undefined,
      });
      setNotice(`Schema operation ${alterAction} completed.`);
      setShowAlter(false);
      setAlterColName('');
      setAlterConfirmDestructive(false);
      setAlterConfirmTableName('');
      onSchemaChanged();
      if (alterAction !== 'DROP_TABLE') {
        void loadRows();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schema alter failed');
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="font-mono text-base">
                  {meta.schema}.{meta.name}
                </CardTitle>
                <Badge variant="secondary">{meta.type}</Badge>
                {!meta.writable && <Badge variant="warning">Read-only</Badge>}
              </div>
              <CardDescription>
                {meta.readOnlyReason ??
                  `Primary key: ${meta.primaryKeyColumns.join(', ')} • ${browseData?.totalRows ?? 0} total rows`}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {meta.type === 'TABLE' && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const init: Record<string, string> = {};
                      meta.columns.forEach((c) => {
                        init[c.name] = '';
                      });
                      setInsertValues(init);
                    }}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    Insert Row
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowCsvImport((v) => !v)}
                  >
                    <Upload className="mr-1 h-3.5 w-3.5" />
                    Import CSV
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowAlter((v) => !v)}
                  >
                    <Settings2 className="mr-1 h-3.5 w-3.5" />
                    Alter
                  </Button>
                </>
              )}
              <Button type="button" size="sm" variant="outline" onClick={handleExportTableCsv}>
                <Download className="mr-1 h-3.5 w-3.5" />
                Export CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadRows()}
                disabled={loading}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {error && (
            <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search across columns..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <select
              value={filterCol}
              onChange={(e) => {
                setFilterCol(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded border border-border bg-background px-2 text-xs"
            >
              <option value="">Filter column...</option>
              {meta.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            {filterCol && (
              <>
                <select
                  value={filterOp}
                  onChange={(e) => setFilterOp(e.target.value)}
                  className="h-8 rounded border border-border bg-background px-2 text-xs"
                >
                  <option value="contains">contains</option>
                  <option value="eq">=</option>
                  <option value="neq">&lt;&gt;</option>
                  <option value="gt">&gt;</option>
                  <option value="lt">&lt;</option>
                  <option value="is_null">IS NULL</option>
                  <option value="not_null">IS NOT NULL</option>
                </select>
                {filterOp !== 'is_null' && filterOp !== 'not_null' && (
                  <Input
                    value={filterVal}
                    onChange={(e) => {
                      setFilterVal(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Filter value..."
                    className="h-8 w-36 text-xs"
                  />
                )}
              </>
            )}
          </div>

          {/* Insert Row Modal */}
          {insertValues && (
            <form
              onSubmit={handleInsertSubmit}
              className="space-y-3 rounded-lg border border-border bg-muted/30 p-3"
            >
              <p className="text-xs font-semibold">Insert New Row (leave blank for NULL / default)</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {meta.columns.map((c) => (
                  <div key={c.name} className="space-y-1">
                    <Label className="font-mono text-[11px]">
                      {c.name} <span className="text-muted-foreground">({c.udtName})</span>
                    </Label>
                    <Input
                      value={insertValues[c.name] ?? ''}
                      onChange={(e) =>
                        setInsertValues((prev) => ({ ...(prev ?? {}), [c.name]: e.target.value }))
                      }
                      placeholder={c.isIdentity ? 'auto-generated' : c.nullable ? 'NULL' : 'required'}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm">
                  Insert
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setInsertValues(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {/* Edit Row Modal */}
          {editTarget && (
            <form
              onSubmit={handleEditSubmit}
              className="space-y-3 rounded-lg border border-border bg-muted/30 p-3"
            >
              <p className="text-xs font-semibold">
                Edit Row ({meta.primaryKeyColumns.map((pk) => `${pk}=${String(editTarget.key[pk])}`).join(', ')})
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {meta.columns.map((c) => {
                  const isPk = meta.primaryKeyColumns.includes(c.name);
                  return (
                    <div key={c.name} className="space-y-1">
                      <Label className="font-mono text-[11px]">
                        {c.name} {isPk ? '(PK)' : ''}
                      </Label>
                      <Input
                        value={editTarget.values[c.name] ?? ''}
                        disabled={isPk}
                        onChange={(e) =>
                          setEditTarget((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  values: { ...prev.values, [c.name]: e.target.value },
                                }
                              : null,
                          )
                        }
                        placeholder="Type __NULL__ for NULL"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm">
                  Save Changes
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditTarget(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {/* Delete Row Confirmation */}
          {deleteTarget && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs">
              <span>
                Delete row with key{' '}
                <strong className="font-mono">{JSON.stringify(deleteTarget)}</strong>? This action
                cannot be undone.
              </span>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="destructive" onClick={handleDeleteConfirm}>
                  Confirm Delete
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* CSV Import Wizard */}
          {showCsvImport && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold">
                CSV Import into {meta.schema}.{meta.name} (max 500 rows, transactional)
              </p>
              <input
                type="file"
                accept=".csv,text/csv"
                className="text-xs"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setCsvText(String(reader.result ?? ''));
                  reader.readAsText(file);
                }}
              />
              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={4}
                placeholder="Or paste CSV content with header row..."
                className="w-full rounded border border-border bg-background p-2 font-mono text-xs"
              />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={handleCsvPreview}>
                  Validate & Preview
                </Button>
                {csvPreview?.valid && (
                  <Button type="button" size="sm" onClick={handleCsvImportExecute}>
                    Import {csvPreview.totalRows} Row(s)
                  </Button>
                )}
              </div>
              {csvPreview && (
                <div className="space-y-2 text-xs">
                  <p>
                    Matched columns: <span className="font-mono">{JSON.stringify(csvPreview.mapping)}</span>
                  </p>
                  {csvPreview.validationErrors && csvPreview.validationErrors.length > 0 && (
                    <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-destructive">
                      {csvPreview.validationErrors.map((ve, i) => (
                        <div key={i}>
                          Row {ve.row} ({ve.column}): {ve.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Alter Table Panel */}
          {showAlter && (
            <form
              onSubmit={handleAlterSubmit}
              className="space-y-3 rounded-lg border border-border bg-muted/20 p-3 text-xs"
            >
              <p className="font-semibold">Alter Table {meta.name}</p>
              <div className="flex flex-wrap items-end gap-2">
                <select
                  value={alterAction}
                  onChange={(e) =>
                    setAlterAction(e.target.value as 'ADD_COLUMN' | 'DROP_COLUMN' | 'DROP_TABLE')
                  }
                  className="h-8 rounded border border-border bg-background px-2"
                >
                  <option value="ADD_COLUMN">Add Column</option>
                  <option value="DROP_COLUMN">Drop Column</option>
                  <option value="DROP_TABLE">Drop Table</option>
                </select>
                {alterAction !== 'DROP_TABLE' && (
                  <Input
                    value={alterColName}
                    onChange={(e) => setAlterColName(e.target.value)}
                    placeholder="column_name"
                    className="h-8 w-40 font-mono text-xs"
                    required
                  />
                )}
                {alterAction === 'ADD_COLUMN' && (
                  <select
                    value={alterColType}
                    onChange={(e) => setAlterColType(e.target.value)}
                    className="h-8 rounded border border-border bg-background px-2 font-mono"
                  >
                    {PG_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                )}
                {(alterAction === 'DROP_COLUMN' || alterAction === 'DROP_TABLE') && (
                  <label className="flex items-center gap-1 text-destructive">
                    <input
                      type="checkbox"
                      checked={alterConfirmDestructive}
                      onChange={(e) => setAlterConfirmDestructive(e.target.checked)}
                    />
                    Confirm destructive operation
                  </label>
                )}
                {alterAction === 'DROP_TABLE' && (
                  <Input
                    value={alterConfirmTableName}
                    onChange={(e) => setAlterConfirmTableName(e.target.value)}
                    placeholder={`Type ${meta.name}`}
                    className="h-8 w-40 font-mono text-xs"
                    required
                  />
                )}
                <Button
                  type="submit"
                  size="sm"
                  variant={alterAction === 'ADD_COLUMN' ? 'default' : 'destructive'}
                >
                  Execute
                </Button>
              </div>
            </form>
          )}

          {/* Data Grid */}
          <div className="max-h-[460px] overflow-auto rounded border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted">
                <tr className="border-b border-border text-muted-foreground">
                  {meta.writable && <th className="w-20 px-2 py-2">Actions</th>}
                  {meta.columns.map((c) => (
                    <th key={c.name} className="px-3 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (sortBy === c.name) {
                            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          } else {
                            setSortBy(c.name);
                            setSortDir('asc');
                          }
                        }}
                        className="flex items-center gap-1 font-mono font-semibold hover:text-foreground"
                      >
                        <span>{c.name}</span>
                        {sortBy === c.name &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : (
                            <ArrowDown className="h-3 w-3" />
                          ))}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(browseData?.rows ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={meta.columns.length + (meta.writable ? 1 : 0)}
                      className="px-3 py-6 text-center text-muted-foreground"
                    >
                      {loading ? 'Loading rows...' : 'No matching rows.'}
                    </td>
                  </tr>
                ) : (
                  (browseData?.rows ?? []).map((row, idx) => (
                    <tr key={idx} className="border-b border-border/50 hover:bg-muted/30">
                      {meta.writable && (
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Edit row"
                              onClick={() => {
                                const vals: Record<string, string> = {};
                                meta.columns.forEach((c) => {
                                  const v = row[c.name];
                                  vals[c.name] =
                                    v === null || v === undefined
                                      ? '__NULL__'
                                      : typeof v === 'object'
                                        ? JSON.stringify(v)
                                        : String(v);
                                });
                                setEditTarget({ key: buildRowKey(row), values: vals });
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              title="Delete row"
                              onClick={() => setDeleteTarget(buildRowKey(row))}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                      {meta.columns.map((c) => {
                        const val = row[c.name];
                        return (
                          <td
                            key={c.name}
                            className="max-w-[260px] truncate px-3 py-1.5 font-mono"
                            title={
                              val === null
                                ? 'NULL'
                                : typeof val === 'object'
                                  ? JSON.stringify(val)
                                  : String(val)
                            }
                          >
                            {val === null || val === undefined ? (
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
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <span>
                Page {page} of {totalPages} ({browseData?.totalRows ?? 0} rows)
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-7 rounded border border-border bg-background px-1.5"
              >
                {[10, 25, 50, 100].map((s) => (
                  <option key={s} value={s}>
                    {s} / page
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
