'use client';

import * as React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { StudioSchemaResponse, StudioTableMeta } from '@/lib/database-client';
import { formatBytes } from '@/lib/storage-client';

interface SchemaExplorerProps {
  schemaData: StudioSchemaResponse | null;
  loading: boolean;
  selectedTableKey: string | null;
  canWrite: boolean;
  onSelectTable: (table: StudioTableMeta) => void;
  onRefresh: () => void;
  onOpenCreateTable: () => void;
}

export function SchemaExplorer({
  schemaData,
  loading,
  selectedTableKey,
  canWrite,
  onSelectTable,
  onRefresh,
  onOpenCreateTable,
}: SchemaExplorerProps) {
  const [expandedSchemas, setExpandedSchemas] = React.useState<Record<string, boolean>>({
    public: true,
  });
  const [expandedDetails, setExpandedDetails] = React.useState<Record<string, boolean>>({});

  const toggleSchema = (s: string) => {
    setExpandedSchemas((prev) => ({ ...prev, [s]: !(prev[s] ?? true) }));
  };

  const toggleDetails = (key: string) => {
    setExpandedDetails((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const schemas = schemaData?.schemas ?? [];
  const tables = schemaData?.tables ?? [];

  return (
    <div className="flex flex-col rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Schema Explorer
          </p>
          <p className="text-xs text-muted-foreground">
            {tables.length} object{tables.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {canWrite && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              onClick={onOpenCreateTable}
              title="Create table"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Table
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh schema"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="max-h-[640px] overflow-y-auto p-2 text-xs">
        {loading && !schemaData && (
          <p className="px-2 py-4 text-muted-foreground">Introspecting database schema...</p>
        )}
        {!loading && schemas.length === 0 && (
          <p className="px-2 py-4 text-muted-foreground">No accessible schemas found.</p>
        )}

        {schemas.map((schemaName) => {
          const schemaTables = tables.filter((t) => t.schema === schemaName);
          const isOpen = expandedSchemas[schemaName] ?? true;

          return (
            <div key={schemaName} className="mb-1.5">
              <button
                type="button"
                onClick={() => toggleSchema(schemaName)}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-medium text-foreground hover:bg-muted/60"
              >
                <span className="flex items-center gap-1.5">
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                  <span className="font-mono">{schemaName}</span>
                </span>
                <Badge variant="secondary" className="text-[10px]">
                  {schemaTables.length}
                </Badge>
              </button>

              {isOpen && (
                <div className="mt-0.5 space-y-1 pl-3">
                  {schemaTables.length === 0 && (
                    <p className="px-2 py-1 text-[11px] text-muted-foreground">Empty schema</p>
                  )}
                  {schemaTables.map((t) => {
                    const key = `${t.schema}.${t.name}`;
                    const selected = selectedTableKey === key;
                    const showMeta = expandedDetails[key] ?? selected;

                    return (
                      <div
                        key={key}
                        className={`rounded border ${
                          selected
                            ? 'border-primary/50 bg-primary/5'
                            : 'border-transparent hover:border-border/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectTable(t)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            {t.type === 'VIEW' ? (
                              <Eye className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                            ) : (
                              <Table2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                            )}
                            <span className="truncate font-mono font-medium text-foreground">
                              {t.name}
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className="text-[10px] text-muted-foreground">
                              ~{t.estimatedRows}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleDetails(key)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted"
                              title="Toggle columns & indexes"
                            >
                              {showMeta ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        </div>

                        {showMeta && (
                          <div className="border-t border-border/50 px-2 py-1.5 text-[11px] text-muted-foreground">
                            <div className="mb-1 flex items-center justify-between">
                              <span>{t.type}</span>
                              <span>{formatBytes(t.sizeBytes)}</span>
                            </div>
                            <div className="space-y-0.5">
                              {t.columns.map((c) => (
                                <div
                                  key={c.name}
                                  className="flex items-center justify-between gap-2 font-mono"
                                >
                                  <span className="flex items-center gap-1 truncate text-foreground">
                                    {c.isPrimaryKey && (
                                      <KeyRound className="h-2.5 w-2.5 shrink-0 text-amber-500" />
                                    )}
                                    <span className="truncate">{c.name}</span>
                                  </span>
                                  <span className="shrink-0 text-[10px] text-muted-foreground">
                                    {c.udtName}
                                    {!c.nullable ? ' NOT NULL' : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {t.foreignKeys.length > 0 && (
                              <div className="mt-1.5 border-t border-border/40 pt-1">
                                <p className="mb-0.5 font-semibold text-foreground">Foreign Keys</p>
                                {t.foreignKeys.map((fk) => (
                                  <div
                                    key={fk.constraintName}
                                    className="flex items-center gap-1 truncate font-mono text-[10px]"
                                  >
                                    <Link2 className="h-2.5 w-2.5 shrink-0" />
                                    <span>
                                      {fk.column} → {fk.referencedTable}.{fk.referencedColumn}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {t.indexes.length > 0 && (
                              <div className="mt-1.5 border-t border-border/40 pt-1">
                                <p className="mb-0.5 font-semibold text-foreground">
                                  Indexes ({t.indexes.length})
                                </p>
                                {t.indexes.map((ix) => (
                                  <div key={ix.name} className="truncate font-mono text-[10px]">
                                    {ix.name} {ix.isPrimary ? '(PK)' : ix.isUnique ? '(UQ)' : ''}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
