export interface DatabaseItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  provider: string;
  isSimulation: boolean;
  status: 'PROVISIONING' | 'READY' | 'FAILED' | 'DELETING' | 'DELETED' | 'DELETION_FAILED';
  physicalDatabase: string | null;
  username: string | null;
  host: string;
  port: number;
  sslMode: string;
  allocatedBytes: number;
  observedSizeBytes: number;
  lastMeasuredAt: string | null;
  connectionLimit: number;
  activeConnections: number;
  credentialVersion: number;
  lastRotatedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  environment?: {
    id: string;
    name: string;
    slug: string;
    project?: { id: string; name: string; slug: string };
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseDetail extends DatabaseItem {
  operations: Array<{
    id: string;
    type: string;
    status: string;
    attemptCount: number;
    maxAttempts: number;
    errorCode: string | null;
    errorMessage: string | null;
    createdAt: string;
  }>;
  hasPendingCredentialDelivery: boolean;
  credentialDeliveryExpiresAt: string | null;
  connectionInfo: {
    localOnly: boolean;
    transportNotice: string;
    isolationNotice: string;
    quotaNotice: string;
    rotationPolicy: string;
    connectionUriTemplate: string | null;
  };
}

export interface DatabaseCredentialsResponse {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  sslMode: string;
  connectionUri: string;
  credentialVersion: number;
  oneTimeDelivery: boolean;
}

export interface DatabaseBackupItem {
  id: string;
  databaseId: string | null;
  sourceResourceId: string;
  sizeBytes: number;
  sha256: string | null;
  status: 'PENDING' | 'READY' | 'FAILED' | 'DELETED';
  retentionDays: number;
  errorMessage: string | null;
  completedAt: string | null;
  createdAt: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(data.message)) message = data.message.join(', ');
      else if (data.message) message = data.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function listDatabases(workspaceId: string): Promise<DatabaseItem[]> {
  return requestJson<DatabaseItem[]>(`/api/v1/workspaces/${workspaceId}/databases`);
}

export function createDatabase(
  workspaceId: string,
  payload: {
    projectId: string;
    environmentId: string;
    name: string;
    slug?: string;
    storageMb: number;
  },
  idempotencyKey?: string,
) {
  return requestJson<{ resource: { id: string }; operation: { id: string } }>(
    `/api/v1/workspaces/${workspaceId}/databases`,
    {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ ...payload, provider: 'POSTGRESQL' }),
    },
  );
}

export function getDatabaseDetail(
  workspaceId: string,
  databaseId: string,
): Promise<DatabaseDetail> {
  return requestJson<DatabaseDetail>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}`,
  );
}

export function refreshDatabaseStats(workspaceId: string, databaseId: string) {
  return requestJson<{
    observedSizeBytes: number;
    allocatedBytes: number;
    activeConnections: number;
    connectionLimit: number;
    overAllocatedWarning: boolean;
    lastMeasuredAt: string;
  }>(`/api/v1/workspaces/${workspaceId}/databases/${databaseId}/stats`);
}

export function retrieveDatabaseCredentials(
  workspaceId: string,
  databaseId: string,
): Promise<DatabaseCredentialsResponse> {
  return requestJson<DatabaseCredentialsResponse>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/credentials`,
    { method: 'POST' },
  );
}

export function rotateDatabasePassword(workspaceId: string, databaseId: string) {
  return requestJson<{ credentialVersion: number; lastRotatedAt: string; rotationPolicy: string }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/rotate-password`,
    { method: 'POST' },
  );
}

export function listDatabaseBackups(
  workspaceId: string,
  databaseId: string,
): Promise<DatabaseBackupItem[]> {
  return requestJson<DatabaseBackupItem[]>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/backups`,
  );
}

export function createDatabaseBackup(workspaceId: string, databaseId: string) {
  return requestJson<DatabaseBackupItem>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/backups`,
    { method: 'POST' },
  );
}

export function restoreDatabaseBackup(
  workspaceId: string,
  backupId: string,
  payload: { name: string; slug?: string; storageMb?: number },
): Promise<DatabaseDetail> {
  return requestJson<DatabaseDetail>(
    `/api/v1/workspaces/${workspaceId}/databases/backups/${backupId}/restore`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function deleteDatabase(workspaceId: string, databaseId: string, confirmName: string) {
  return requestJson<{ resource: { id: string; status: string } }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ confirmName }),
    },
  );
}

export function updateDatabaseBackupPolicy(
  workspaceId: string,
  databaseId: string,
  payload: { backupScheduleCron?: string | null; backupRetentionDays?: number },
) {
  return requestJson<{ backupScheduleCron: string | null; backupRetentionDays: number }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/backup-policy`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  );
}

export function cleanupDatabaseBackups(workspaceId: string, databaseId: string) {
  return requestJson<{ deletedCount: number }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/backups/cleanup`,
    { method: 'POST' },
  );
}

export interface StudioTableColumnMeta {
  name: string;
  dataType: string;
  udtName: string;
  nullable: boolean;
  defaultValue: string | null;
  ordinalPosition: number;
  isIdentity: boolean;
  isPrimaryKey: boolean;
}

export interface StudioTableMeta {
  schema: string;
  name: string;
  type: 'TABLE' | 'VIEW';
  estimatedRows: number;
  sizeBytes: number;
  primaryKeyColumns: string[];
  uniqueKeyColumns: string[];
  writable: boolean;
  readOnlyReason: string | null;
  columns: StudioTableColumnMeta[];
  foreignKeys: Array<{
    constraintName: string;
    column: string;
    referencedSchema: string;
    referencedTable: string;
    referencedColumn: string;
  }>;
  indexes: Array<{
    name: string;
    isUnique: boolean;
    isPrimary: boolean;
    definition: string;
  }>;
}

export interface StudioSchemaResponse {
  databaseId: string;
  physicalDatabase: string;
  schemas: string[];
  tables: StudioTableMeta[];
}

export interface StudioBrowseResponse {
  meta: StudioTableMeta;
  page: number;
  pageSize: number;
  totalRows: number;
  rows: Record<string, unknown>[];
}

export interface StudioSqlExecuteResponse {
  runId: string;
  mode: 'READ_ONLY' | 'WRITE';
  durationMs: number;
  command: string;
  fields: Array<{ name: string; dataTypeID: number }>;
  rows: Record<string, unknown>[];
  rowCount: number;
  returnedRowCount: number;
  truncated: boolean;
}

export interface StudioQueryHistoryItem {
  id: string;
  actorUserId: string;
  mode: 'READ_ONLY' | 'WRITE';
  status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT';
  durationMs: number;
  rowCount: number;
  errorCode: string | null;
  createdAt: string;
}

export interface StudioSavedQueryItem {
  id: string;
  name: string;
  description: string | null;
  sqlText: string;
  mode: 'READ_ONLY' | 'WRITE';
  createdAt: string;
  updatedAt: string;
}

export interface StudioMetricsResponse {
  databaseId: string;
  physicalDatabase: string;
  sizeBytes: number;
  allocatedBytes: number;
  activeConnections: number;
  connectionLimit: number;
  transactions: { committed: number; rolledBack: number };
  cacheHitRatio: number;
  tuples: {
    returned: number;
    fetched: number;
    inserted: number;
    updated: number;
    deleted: number;
  };
  tableSizes: Array<{
    schema: string;
    table: string;
    sizeBytes: number;
    liveRows: number;
    deadRows: number;
  }>;
  queryStatsAvailable: boolean;
  queryStatsNote: string | null;
}

export function getStudioSchema(workspaceId: string, databaseId: string) {
  return requestJson<StudioSchemaResponse>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/schema`,
  );
}

export function browseStudioTableRows(
  workspaceId: string,
  databaseId: string,
  schema: string,
  table: string,
  params: {
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
    filterCol?: string;
    filterOp?: string;
    filterVal?: string;
    search?: string;
  },
) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<StudioBrowseResponse>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows${suffix}`,
  );
}

export function insertStudioTableRow(
  workspaceId: string,
  databaseId: string,
  schema: string,
  table: string,
  values: Record<string, unknown>,
) {
  return requestJson<{ row: Record<string, unknown> }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
    { method: 'POST', body: JSON.stringify({ values }) },
  );
}

export function updateStudioTableRow(
  workspaceId: string,
  databaseId: string,
  schema: string,
  table: string,
  key: Record<string, unknown>,
  values: Record<string, unknown>,
) {
  return requestJson<{ row: Record<string, unknown> }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
    { method: 'PATCH', body: JSON.stringify({ key, values }) },
  );
}

export function deleteStudioTableRow(
  workspaceId: string,
  databaseId: string,
  schema: string,
  table: string,
  key: Record<string, unknown>,
) {
  return requestJson<{ deleted: boolean }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
    { method: 'DELETE', body: JSON.stringify({ key, confirmDelete: true }) },
  );
}

export function createStudioTable(
  workspaceId: string,
  databaseId: string,
  payload: {
    schema: string;
    tableName: string;
    columns: Array<{
      name: string;
      type: string;
      nullable: boolean;
      primaryKey: boolean;
      unique: boolean;
      identity: boolean;
      defaultKind: string;
      defaultLiteral?: string;
    }>;
    previewOnly?: boolean;
    confirmSchemaChange?: boolean;
  },
) {
  return requestJson<{ sqlPreview: string; executed: boolean }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function alterStudioTable(
  workspaceId: string,
  databaseId: string,
  schema: string,
  table: string,
  payload: {
    action: 'ADD_COLUMN' | 'RENAME_COLUMN' | 'DROP_COLUMN' | 'DROP_TABLE';
    columnName?: string;
    newColumnName?: string;
    columnType?: string;
    nullable?: boolean;
    confirmSchemaChange: boolean;
    confirmDestructive?: boolean;
    confirmTableName?: string;
  },
) {
  return requestJson<{ executed: boolean; sql: string }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/alter`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function executeStudioSql(
  workspaceId: string,
  databaseId: string,
  payload: {
    sql: string;
    mode: 'READ_ONLY' | 'WRITE';
    confirmWrite?: boolean;
    runId?: string;
  },
) {
  return requestJson<StudioSqlExecuteResponse>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/sql/execute`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function cancelStudioSql(workspaceId: string, databaseId: string, runId: string) {
  return requestJson<{ cancelled: boolean }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/sql/${encodeURIComponent(runId)}/cancel`,
    { method: 'POST' },
  );
}

export function listStudioQueryHistory(workspaceId: string, databaseId: string) {
  return requestJson<StudioQueryHistoryItem[]>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/history`,
  );
}

export function listStudioSavedQueries(workspaceId: string, databaseId: string) {
  return requestJson<StudioSavedQueryItem[]>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/saved-queries`,
  );
}

export function createStudioSavedQuery(
  workspaceId: string,
  databaseId: string,
  payload: { name: string; description?: string; sqlText: string; mode: 'READ_ONLY' | 'WRITE' },
) {
  return requestJson<StudioSavedQueryItem>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/saved-queries`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function deleteStudioSavedQuery(workspaceId: string, databaseId: string, queryId: string) {
  return requestJson<{ deleted: boolean }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/saved-queries/${encodeURIComponent(queryId)}`,
    { method: 'DELETE' },
  );
}

export function exportStudioCsv(
  workspaceId: string,
  databaseId: string,
  payload: { schema?: string; table?: string; sql?: string },
) {
  return requestJson<{ filename: string; rowCount: number; csv: string }>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/csv/export`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function importStudioCsv(
  workspaceId: string,
  databaseId: string,
  payload: {
    schema: string;
    table: string;
    csvText: string;
    columnMapping?: Record<string, string>;
    previewOnly?: boolean;
  },
) {
  return requestJson<{
    previewOnly: boolean;
    headers?: string[];
    tableColumns?: Array<{ name: string; dataType: string; nullable: boolean }>;
    mapping: Record<string, string>;
    totalRows?: number;
    sampleRows?: string[][];
    validationErrors?: Array<{ row: number; column: string; message: string }>;
    valid?: boolean;
    importedRows?: number;
  }>(`/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/csv/import`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getStudioMetrics(workspaceId: string, databaseId: string) {
  return requestJson<StudioMetricsResponse>(
    `/api/v1/workspaces/${workspaceId}/databases/${databaseId}/studio/metrics`,
  );
}
