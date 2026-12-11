import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  PostgresProviderAdapter,
  type StudioPool,
  type StudioPoolClient,
  cancelStudioClient,
  createStudioPool,
  decryptCustomerPassword,
} from '@cloud/provisioning';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import {
  ALLOWED_COLUMN_TYPES,
  ALLOWED_DEFAULT_KINDS,
  STUDIO_LIMITS,
  type StudioTableMeta,
  SYSTEM_SCHEMAS,
  assertValidPgIdent,
  escapeCsvCell,
  formatValueForJson,
  parseCsvText,
  quotePgIdent,
  quotePgLiteral,
} from './database-studio.types';

interface StudioDbContext {
  id: string;
  workspaceId: string;
  resourceId: string;
  physicalDatabase: string;
  host: string;
  port: number;
  studioRole: string;
  studioEncryptedPassword: string;
}

interface ActiveRunInfo {
  client: StudioPoolClient;
  workspaceId: string;
  databaseId: string;
  actorUserId: string;
  startedAt: number;
}

// node-postgres supports queryMode at runtime even where its types omit the option.
function singleStatement(text: string) {
  return { text, queryMode: 'extended' as const };
}

@Injectable()
export class DatabaseStudioService implements OnModuleDestroy {
  private readonly pgAdapter = new PostgresProviderAdapter();
  private readonly pools = new Map<string, { credentialKey: string; pool: StudioPool }>();
  private readonly activeCounts = new Map<string, number>();
  private readonly activeRuns = new Map<string, ActiveRunInfo>();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  async onModuleDestroy() {
    for (const entry of this.pools.values()) {
      await entry.pool.end().catch(() => undefined);
    }
    this.pools.clear();
  }

  private async resolveStudioDb(workspaceId: string, databaseId: string): Promise<StudioDbContext> {
    const prisma = await this.databaseService.getVerifiedClient();
    const db = await prisma.databaseInstance.findFirst({
      where: { id: databaseId, workspaceId },
      include: { resource: true },
    });
    if (!db) {
      throw new NotFoundException('Database not found');
    }
    if (db.resource.status !== 'READY' || db.resource.isSimulation) {
      throw new ConflictException(`Database is not ready (status: ${db.resource.status})`);
    }

    let studioRole = db.studioRole;
    let studioEncryptedPassword = db.studioEncryptedPassword;
    if (!studioRole || !studioEncryptedPassword) {
      const provisioned = await this.pgAdapter.ensureStudioRole(db.resourceId);
      const updated = await prisma.databaseInstance.update({
        where: { id: db.id },
        data: {
          studioRole: provisioned.studioRole,
          studioEncryptedPassword: provisioned.encryptedCredential,
        },
      });
      studioRole = updated.studioRole!;
      studioEncryptedPassword = updated.studioEncryptedPassword!;
    }

    return {
      id: db.id,
      workspaceId: db.workspaceId,
      resourceId: db.resourceId,
      physicalDatabase: db.physicalDatabase,
      host: db.host,
      port: db.port,
      studioRole,
      studioEncryptedPassword,
    };
  }

  private getPool(ctx: StudioDbContext): StudioPool {
    const credentialKey = `${ctx.studioRole}:${ctx.studioEncryptedPassword.slice(0, 24)}`;
    const existing = this.pools.get(ctx.id);
    if (existing && existing.credentialKey === credentialKey) {
      return existing.pool;
    }
    if (existing) {
      void existing.pool.end().catch(() => undefined);
    }
    const password = decryptCustomerPassword(ctx.studioEncryptedPassword);
    const pool = createStudioPool({
      host: ctx.host,
      port: ctx.port,
      database: ctx.physicalDatabase,
      user: ctx.studioRole,
      password,
      max: STUDIO_LIMITS.POOL_MAX,
      idleTimeoutMillis: STUDIO_LIMITS.POOL_IDLE_MS,
      connectionTimeoutMillis: STUDIO_LIMITS.CONNECT_TIMEOUT_MS,
    });
    this.pools.set(ctx.id, { credentialKey, pool });
    return pool;
  }

  private async withStudioTx<T>(
    ctx: StudioDbContext,
    opts: { readOnly: boolean; timeoutMs?: number; runId?: string; actorUserId?: string; discardAfterUse?: boolean },
    fn: (client: StudioPoolClient) => Promise<T>,
  ): Promise<T> {
    const currentCount = this.activeCounts.get(ctx.id) ?? 0;
    if (currentCount >= STUDIO_LIMITS.MAX_CONCURRENT_QUERIES_PER_DB) {
      throw new ConflictException(
        `Database studio concurrency limit (${STUDIO_LIMITS.MAX_CONCURRENT_QUERIES_PER_DB}) reached. Please wait for active queries to finish.`,
      );
    }
    this.activeCounts.set(ctx.id, currentCount + 1);

    let client: StudioPoolClient | undefined;
    const timeoutMs = Math.min(
      Math.max(100, Math.floor(opts.timeoutMs ?? STUDIO_LIMITS.STATEMENT_TIMEOUT_MS)),
      STUDIO_LIMITS.MAX_STATEMENT_TIMEOUT_MS,
    );

    let txActive = false;
    let discardClient = Boolean(opts.discardAfterUse);
    try {
      client = await this.getPool(ctx).connect();
      await client.query(opts.readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
      txActive = true;
      if (opts.readOnly) {
        await client.query('SET LOCAL default_transaction_read_only = on');
      }
      await client.query(`SET LOCAL statement_timeout = ${timeoutMs}`);
      await client.query(`SET LOCAL lock_timeout = ${STUDIO_LIMITS.LOCK_TIMEOUT_MS}`);
      await client.query(
        `SET LOCAL idle_in_transaction_session_timeout = ${STUDIO_LIMITS.IDLE_IN_TX_TIMEOUT_MS}`,
      );

      if (opts.runId && opts.actorUserId) {
        this.activeRuns.set(opts.runId, {
          client,
          workspaceId: ctx.workspaceId,
          databaseId: ctx.id,
          actorUserId: opts.actorUserId,
          startedAt: Date.now(),
        });
      }

      const result = await fn(client);
      if (opts.readOnly) {
        const roCheck = await client.query<{ transaction_read_only: string }>('SHOW transaction_read_only');
        if (roCheck.rows[0]?.transaction_read_only !== 'on') {
          throw new BadRequestException('Read-only transaction cannot be switched to read-write');
        }
      }
      const stCheck = await client.query<{ statement_timeout: string }>('SHOW statement_timeout');
      const timeout = stCheck.rows[0]?.statement_timeout;
      if (timeout !== `${timeoutMs / 1000}s` && timeout !== `${timeoutMs}ms`) {
        throw new BadRequestException('Enforced statement_timeout cannot be modified');
      }
      await client.query('COMMIT');
      txActive = false;
      return result;
    } catch (err) {
      discardClient = true;
      if (txActive && client) {
        await client.query('ROLLBACK').catch(() => undefined);
      }
      throw err;
    } finally {
      if (opts.runId) {
        this.activeRuns.delete(opts.runId);
      }
      client?.release(discardClient);
      const nextCount = (this.activeCounts.get(ctx.id) ?? 1) - 1;
      if (nextCount <= 0) this.activeCounts.delete(ctx.id);
      else this.activeCounts.set(ctx.id, nextCount);
    }
  }

  private async introspectTables(client: StudioPoolClient): Promise<{
    schemas: string[];
    tables: StudioTableMeta[];
  }> {
    const schemaRes = await client.query<{ schema_name: string }>(
      `SELECT nspname AS schema_name
       FROM pg_catalog.pg_namespace
       WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
         AND nspname NOT LIKE 'pg_temp_%'
         AND nspname NOT LIKE 'pg_toast_temp_%'
       ORDER BY CASE WHEN nspname = 'public' THEN 0 ELSE 1 END, nspname`,
    );
    const schemas = schemaRes.rows.map((r) => r.schema_name).filter((s) => !SYSTEM_SCHEMAS.has(s));

    const relRes = await client.query<{
      schema_name: string;
      rel_name: string;
      relkind: string;
      est_rows: string;
      size_bytes: string;
    }>(
      `SELECT n.nspname AS schema_name,
              c.relname AS rel_name,
              c.relkind::text AS relkind,
              GREATEST(c.reltuples, 0)::bigint::text AS est_rows,
              CASE WHEN c.relkind IN ('r', 'p') THEN pg_total_relation_size(c.oid)::bigint::text ELSE '0' END AS size_bytes
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r', 'p', 'v')
         AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
         AND n.nspname NOT LIKE 'pg_temp_%'
         AND n.nspname NOT LIKE 'pg_toast_temp_%'
       ORDER BY n.nspname, c.relname`,
    );

    const colRes = await client.query<{
      table_schema: string;
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
      ordinal_position: number;
      is_identity: string;
    }>(
      `SELECT table_schema, table_name, column_name, data_type, udt_name,
              is_nullable, column_default, ordinal_position, is_identity
       FROM information_schema.columns
       WHERE table_schema NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
         AND table_schema NOT LIKE 'pg_temp_%'
       ORDER BY table_schema, table_name, ordinal_position`,
    );

    const pkRes = await client.query<{
      schema_name: string;
      table_name: string;
      column_name: string;
      con_type: string;
    }>(
      `SELECT n.nspname AS schema_name,
              c.relname AS table_name,
              a.attname AS column_name,
              con.contype::text AS con_type
       FROM pg_catalog.pg_constraint con
       JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       JOIN unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
       JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
       WHERE con.contype IN ('p', 'u')
         AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
       ORDER BY n.nspname, c.relname, con.contype, k.ord`,
    );

    const fkRes = await client.query<{
      schema_name: string;
      table_name: string;
      constraint_name: string;
      column_name: string;
      ref_schema: string;
      ref_table: string;
      ref_column: string;
    }>(
      `SELECT n.nspname AS schema_name,
              c.relname AS table_name,
              con.conname AS constraint_name,
              a.attname AS column_name,
              rn.nspname AS ref_schema,
              rc.relname AS ref_table,
              ra.attname AS ref_column
       FROM pg_catalog.pg_constraint con
       JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid
       JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
       JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = con.conkey[1]
       JOIN pg_catalog.pg_attribute ra ON ra.attrelid = rc.oid AND ra.attnum = con.confkey[1]
       WHERE con.contype = 'f'
         AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
       ORDER BY n.nspname, c.relname, con.conname`,
    );

    const idxRes = await client.query<{
      schema_name: string;
      table_name: string;
      index_name: string;
      is_unique: boolean;
      is_primary: boolean;
      indexdef: string;
    }>(
      `SELECT n.nspname AS schema_name,
              t.relname AS table_name,
              i.relname AS index_name,
              ix.indisunique AS is_unique,
              ix.indisprimary AS is_primary,
              pg_get_indexdef(i.oid) AS indexdef
       FROM pg_catalog.pg_index ix
       JOIN pg_catalog.pg_class t ON t.oid = ix.indrelid
       JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
       ORDER BY n.nspname, t.relname, i.relname`,
    );

    const tables: StudioTableMeta[] = relRes.rows.map((rel) => {
      const key = `${rel.schema_name}.${rel.rel_name}`;
      const pks = pkRes.rows
        .filter((p) => `${p.schema_name}.${p.table_name}` === key && p.con_type === 'p')
        .map((p) => p.column_name);
      const uqs = pkRes.rows
        .filter((p) => `${p.schema_name}.${p.table_name}` === key && p.con_type === 'u')
        .map((p) => p.column_name);
      const pkSet = new Set(pks);

      const cols = colRes.rows
        .filter((c) => `${c.table_schema}.${c.table_name}` === key)
        .map((c) => ({
          name: c.column_name,
          dataType: c.data_type,
          udtName: c.udt_name,
          nullable: c.is_nullable === 'YES',
          defaultValue: c.column_default,
          ordinalPosition: Number(c.ordinal_position),
          isIdentity: c.is_identity === 'YES',
          isPrimaryKey: pkSet.has(c.column_name),
        }));

      const isView = rel.relkind === 'v';
      const hasReliableKey = pks.length > 0;
      let readOnlyReason: string | null = null;
      if (isView) readOnlyReason = 'Views are read-only';
      else if (!hasReliableKey) readOnlyReason = 'Table has no primary key (read-only for row edits)';

      return {
        schema: rel.schema_name,
        name: rel.rel_name,
        type: isView ? 'VIEW' : 'TABLE',
        estimatedRows: Number(rel.est_rows),
        sizeBytes: Number(rel.size_bytes),
        primaryKeyColumns: pks,
        uniqueKeyColumns: uqs,
        writable: !isView && hasReliableKey,
        readOnlyReason,
        columns: cols,
        foreignKeys: fkRes.rows
          .filter((f) => `${f.schema_name}.${f.table_name}` === key)
          .map((f) => ({
            constraintName: f.constraint_name,
            column: f.column_name,
            referencedSchema: f.ref_schema,
            referencedTable: f.ref_table,
            referencedColumn: f.ref_column,
          })),
        indexes: idxRes.rows
          .filter((ix) => `${ix.schema_name}.${ix.table_name}` === key)
          .map((ix) => ({
            name: ix.index_name,
            isUnique: ix.is_unique,
            isPrimary: ix.is_primary,
            definition: ix.indexdef,
          })),
      };
    });

    return { schemas, tables };
  }

  private async resolveTableMeta(
    client: StudioPoolClient,
    schemaName: string,
    tableName: string,
  ): Promise<StudioTableMeta> {
    const schema = assertValidPgIdent(schemaName, 'schema');
    const table = assertValidPgIdent(tableName, 'table');
    if (SYSTEM_SCHEMAS.has(schema) || schema.startsWith('pg_temp_')) {
      throw new BadRequestException('System schemas are not accessible');
    }
    const { tables } = await this.introspectTables(client);
    const found = tables.find((t) => t.schema === schema && t.name === table);
    if (!found) {
      throw new NotFoundException(`Table or view "${schema}"."${table}" not found`);
    }
    return found;
  }

  async getSchema(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    return this.withStudioTx(ctx, { readOnly: true }, async (client) => {
      const result = await this.introspectTables(client);
      return {
        databaseId: ctx.id,
        physicalDatabase: ctx.physicalDatabase,
        ...result,
      };
    });
  }

  async browseTableRows(
    userId: string,
    workspaceId: string,
    databaseId: string,
    schemaName: string,
    tableName: string,
    query: {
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
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    return this.withStudioTx(ctx, { readOnly: true }, async (client) => {
      const meta = await this.resolveTableMeta(client, schemaName, tableName);
      const colNames = new Set(meta.columns.map((c) => c.name));

      const page = Math.max(1, Math.floor(Number(query.page) || 1));
      const pageSize = Math.min(100, Math.max(1, Math.floor(Number(query.pageSize) || 50)));
      const offset = (page - 1) * pageSize;

      const whereClauses: string[] = [];
      const params: unknown[] = [];

      if (query.filterCol && query.filterCol.trim().length > 0) {
        if (!colNames.has(query.filterCol)) {
          throw new BadRequestException(`Unknown filter column: ${query.filterCol}`);
        }
        const colIdent = quotePgIdent(query.filterCol);
        const op = query.filterOp ?? 'contains';
        if (op === 'is_null') {
          whereClauses.push(`${colIdent} IS NULL`);
        } else if (op === 'not_null') {
          whereClauses.push(`${colIdent} IS NOT NULL`);
        } else {
          const val = query.filterVal ?? '';
          params.push(op === 'contains' ? `%${val}%` : val);
          const idx = params.length;
          if (op === 'eq') whereClauses.push(`${colIdent}::text = $${idx}`);
          else if (op === 'neq') whereClauses.push(`${colIdent}::text <> $${idx}`);
          else if (op === 'gt') whereClauses.push(`${colIdent}::text > $${idx}`);
          else if (op === 'lt') whereClauses.push(`${colIdent}::text < $${idx}`);
          else whereClauses.push(`${colIdent}::text ILIKE $${idx}`);
        }
      }

      if (query.search && query.search.trim().length > 0 && meta.columns.length > 0) {
        params.push(`%${query.search.trim()}%`);
        const idx = params.length;
        const searchable = meta.columns
          .slice(0, 12)
          .map((c) => `COALESCE(${quotePgIdent(c.name)}::text, '') ILIKE $${idx}`);
        whereClauses.push(`(${searchable.join(' OR ')})`);
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;

      const orderParts: string[] = [];
      if (query.sortBy && query.sortBy.trim().length > 0) {
        if (!colNames.has(query.sortBy)) {
          throw new BadRequestException(`Unknown sort column: ${query.sortBy}`);
        }
        const dir = query.sortDir === 'desc' ? 'DESC' : 'ASC';
        orderParts.push(`${quotePgIdent(query.sortBy)} ${dir} NULLS LAST`);
      }
      for (const pk of meta.primaryKeyColumns) {
        if (pk !== query.sortBy) {
          orderParts.push(`${quotePgIdent(pk)} ASC`);
        }
      }
      if (orderParts.length === 0 && meta.type === 'TABLE') {
        orderParts.push('ctid ASC');
      }
      const orderSql = orderParts.length > 0 ? `ORDER BY ${orderParts.join(', ')}` : '';

      const countRes = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM ${qualified} ${whereSql}`,
        params,
      );
      const totalRows = Number(countRes.rows[0]?.total ?? '0');

      const dataParams = [...params, pageSize, offset];
      const rowsRes = await client.query(
        `SELECT * FROM ${qualified} ${whereSql} ${orderSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        dataParams,
      );

      const rows = rowsRes.rows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          out[k] = formatValueForJson(v);
        }
        return out;
      });

      return {
        meta,
        page,
        pageSize,
        totalRows,
        rows,
      };
    });
  }

  async insertTableRow(
    userId: string,
    workspaceId: string,
    databaseId: string,
    schemaName: string,
    tableName: string,
    values: Record<string, unknown>,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    const inserted = await this.withStudioTx(ctx, { readOnly: false }, async (client) => {
      const meta = await this.resolveTableMeta(client, schemaName, tableName);
      if (meta.type !== 'TABLE') {
        throw new BadRequestException('Cannot insert rows into a view');
      }
      const colMap = new Map(meta.columns.map((c) => [c.name, c]));
      const entries = Object.entries(values ?? {}).filter(([k, v]) => colMap.has(k) && v !== undefined);
      const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;

      if (entries.length === 0) {
        const res = await client.query(`INSERT INTO ${qualified} DEFAULT VALUES RETURNING *`);
        return res.rows[0];
      }

      const colsSql = entries.map(([k]) => quotePgIdent(k)).join(', ');
      const placeholders = entries.map((_, i) => `$${i + 1}`).join(', ');
      const params = entries.map(([, v]) => (v === '' ? null : v));

      const res = await client.query(
        `INSERT INTO ${qualified} (${colsSql}) VALUES (${placeholders}) RETURNING *`,
        params,
      );
      return res.rows[0];
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_row_inserted',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: { schema: schemaName, table: tableName },
    });

    return { row: inserted };
  }

  async updateTableRow(
    userId: string,
    workspaceId: string,
    databaseId: string,
    schemaName: string,
    tableName: string,
    key: Record<string, unknown>,
    values: Record<string, unknown>,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    const updated = await this.withStudioTx(ctx, { readOnly: false }, async (client) => {
      const meta = await this.resolveTableMeta(client, schemaName, tableName);
      if (!meta.writable || meta.primaryKeyColumns.length === 0) {
        throw new BadRequestException(
          meta.readOnlyReason ?? 'Table has no primary key and is read-only',
        );
      }
      const colSet = new Set(meta.columns.map((c) => c.name));
      const setEntries = Object.entries(values ?? {}).filter(
        ([k, v]) => colSet.has(k) && v !== undefined,
      );
      if (setEntries.length === 0) {
        throw new BadRequestException('No columns provided to update');
      }

      const params: unknown[] = [];
      const setSql = setEntries
        .map(([k, v]) => {
          params.push(v);
          return `${quotePgIdent(k)} = $${params.length}`;
        })
        .join(', ');

      const whereSql = meta.primaryKeyColumns
        .map((pk) => {
          if (key?.[pk] === undefined || key?.[pk] === null) {
            throw new BadRequestException(`Missing primary key value for "${pk}"`);
          }
          params.push(key[pk]);
          return `${quotePgIdent(pk)} = $${params.length}`;
        })
        .join(' AND ');

      const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;
      const res = await client.query(
        `UPDATE ${qualified} SET ${setSql} WHERE ${whereSql} RETURNING *`,
        params,
      );
      if (res.rowCount !== 1) {
        throw new ConflictException(
          `Expected exactly 1 row to be updated, got ${res.rowCount ?? 0}. Transaction rolled back.`,
        );
      }
      return res.rows[0];
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_row_updated',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: { schema: schemaName, table: tableName },
    });

    return { row: updated };
  }

  async deleteTableRow(
    userId: string,
    workspaceId: string,
    databaseId: string,
    schemaName: string,
    tableName: string,
    key: Record<string, unknown>,
    confirmDelete: boolean,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (!confirmDelete) {
      throw new BadRequestException('Explicit confirmation is required to delete a row');
    }
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    await this.withStudioTx(ctx, { readOnly: false }, async (client) => {
      const meta = await this.resolveTableMeta(client, schemaName, tableName);
      if (!meta.writable || meta.primaryKeyColumns.length === 0) {
        throw new BadRequestException(
          meta.readOnlyReason ?? 'Table has no primary key and is read-only',
        );
      }

      const params: unknown[] = [];
      const whereSql = meta.primaryKeyColumns
        .map((pk) => {
          if (key?.[pk] === undefined || key?.[pk] === null) {
            throw new BadRequestException(`Missing primary key value for "${pk}"`);
          }
          params.push(key[pk]);
          return `${quotePgIdent(pk)} = $${params.length}`;
        })
        .join(' AND ');

      const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;
      const res = await client.query(`DELETE FROM ${qualified} WHERE ${whereSql}`, params);
      if (res.rowCount !== 1) {
        throw new ConflictException(
          `Expected exactly 1 row to be deleted, got ${res.rowCount ?? 0}. Transaction rolled back.`,
        );
      }
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_row_deleted',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: { schema: schemaName, table: tableName },
    });

    return { deleted: true };
  }

  buildCreateTableSql(body: {
    schema?: string;
    tableName?: string;
    columns?: Array<{
      name?: string;
      type?: string;
      nullable?: boolean;
      primaryKey?: boolean;
      unique?: boolean;
      identity?: boolean;
      defaultKind?: string;
      defaultLiteral?: string;
    }>;
  }): string {
    const schema = assertValidPgIdent(body.schema ?? 'public', 'schema');
    if (SYSTEM_SCHEMAS.has(schema) || schema.startsWith('pg_temp_')) {
      throw new BadRequestException('Cannot create tables in system schemas');
    }
    const tableName = assertValidPgIdent(body.tableName, 'tableName');
    const columns = Array.isArray(body.columns) ? body.columns : [];
    if (columns.length === 0 || columns.length > 50) {
      throw new BadRequestException('Table must have between 1 and 50 columns');
    }

    const pkCols: string[] = [];
    const seenCols = new Set<string>();
    const colDefs = columns.map((col) => {
      const colName = assertValidPgIdent(col.name, 'column name');
      if (seenCols.has(colName)) {
        throw new BadRequestException(`Duplicate column name: ${colName}`);
      }
      seenCols.add(colName);

      const type = typeof col.type === 'string' ? col.type.trim().toLowerCase() : '';
      if (!ALLOWED_COLUMN_TYPES.has(type)) {
        throw new BadRequestException(`Unsupported column type: ${col.type}`);
      }

      const parts = [quotePgIdent(colName), type];
      if (col.identity) {
        if (!['integer', 'bigint', 'smallint'].includes(type)) {
          throw new BadRequestException('IDENTITY is only supported on integer, bigint, or smallint columns');
        }
        parts.push('GENERATED BY DEFAULT AS IDENTITY');
      } else if (col.defaultKind && col.defaultKind !== 'NONE') {
        if (!ALLOWED_DEFAULT_KINDS.has(col.defaultKind)) {
          throw new BadRequestException(`Unsupported default kind: ${col.defaultKind}`);
        }
        if (col.defaultKind === 'NULL') parts.push('DEFAULT NULL');
        else if (col.defaultKind === 'NOW') parts.push('DEFAULT now()');
        else if (col.defaultKind === 'CURRENT_DATE') parts.push('DEFAULT CURRENT_DATE');
        else if (col.defaultKind === 'UUID_GEN') parts.push('DEFAULT gen_random_uuid()');
        else if (col.defaultKind === 'TRUE') parts.push('DEFAULT true');
        else if (col.defaultKind === 'FALSE') parts.push('DEFAULT false');
        else if (col.defaultKind === 'LITERAL') {
          const lit = String(col.defaultLiteral ?? '');
          if (lit.length > 120) {
            throw new BadRequestException('Default literal is too long');
          }
          parts.push(`DEFAULT ${quotePgLiteral(lit)}`);
        }
      }

      if (col.primaryKey) {
        pkCols.push(quotePgIdent(colName));
        parts.push('NOT NULL');
      } else if (col.nullable === false) {
        parts.push('NOT NULL');
      }

      if (col.unique && !col.primaryKey) {
        parts.push('UNIQUE');
      }

      return `  ${parts.join(' ')}`;
    });

    if (pkCols.length > 0) {
      colDefs.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
    }

    return `CREATE TABLE ${quotePgIdent(schema)}.${quotePgIdent(tableName)} (\n${colDefs.join(',\n')}\n);`;
  }

  async createTable(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: {
      schema?: string;
      tableName?: string;
      columns?: Array<{
        name?: string;
        type?: string;
        nullable?: boolean;
        primaryKey?: boolean;
        unique?: boolean;
        identity?: boolean;
        defaultKind?: string;
        defaultLiteral?: string;
      }>;
      previewOnly?: boolean;
      confirmSchemaChange?: boolean;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const sqlPreview = this.buildCreateTableSql(body);
    if (body.previewOnly) {
      return { sqlPreview, executed: false };
    }
    if (!body.confirmSchemaChange) {
      throw new BadRequestException('Explicit confirmation is required for schema-changing operations');
    }

    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    await this.withStudioTx(ctx, { readOnly: false }, async (client) => {
      await client.query(sqlPreview);
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_schema_changed',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: {
        operation: 'CREATE_TABLE',
        schema: body.schema ?? 'public',
        table: body.tableName ?? null,
      },
    });

    return { sqlPreview, executed: true };
  }

  async alterTable(
    userId: string,
    workspaceId: string,
    databaseId: string,
    schemaName: string,
    tableName: string,
    body: {
      action: 'ADD_COLUMN' | 'RENAME_COLUMN' | 'DROP_COLUMN' | 'DROP_TABLE';
      columnName?: string;
      newColumnName?: string;
      columnType?: string;
      nullable?: boolean;
      confirmSchemaChange?: boolean;
      confirmDestructive?: boolean;
      confirmTableName?: string;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (!body.confirmSchemaChange) {
      throw new BadRequestException('Explicit confirmation is required for schema changes');
    }

    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    let sql = '';

    await this.withStudioTx(ctx, { readOnly: false }, async (client) => {
      const meta = await this.resolveTableMeta(client, schemaName, tableName);
      if (meta.type !== 'TABLE') {
        throw new BadRequestException('Only base tables can be altered');
      }
      const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;

      if (body.action === 'ADD_COLUMN') {
        const colName = assertValidPgIdent(body.columnName, 'columnName');
        const colType = typeof body.columnType === 'string' ? body.columnType.trim().toLowerCase() : '';
        if (!ALLOWED_COLUMN_TYPES.has(colType)) {
          throw new BadRequestException(`Unsupported column type: ${body.columnType}`);
        }
        const nullClause = body.nullable === false ? ' NOT NULL' : '';
        sql = `ALTER TABLE ${qualified} ADD COLUMN ${quotePgIdent(colName)} ${colType}${nullClause};`;
      } else if (body.action === 'RENAME_COLUMN') {
        const colName = assertValidPgIdent(body.columnName, 'columnName');
        const newColName = assertValidPgIdent(body.newColumnName, 'newColumnName');
        if (!meta.columns.some((c) => c.name === colName)) {
          throw new BadRequestException(`Column "${colName}" does not exist`);
        }
        sql = `ALTER TABLE ${qualified} RENAME COLUMN ${quotePgIdent(colName)} TO ${quotePgIdent(newColName)};`;
      } else if (body.action === 'DROP_COLUMN') {
        if (!body.confirmDestructive) {
          throw new BadRequestException('Destructive confirmation is required to drop a column');
        }
        const colName = assertValidPgIdent(body.columnName, 'columnName');
        if (!meta.columns.some((c) => c.name === colName)) {
          throw new BadRequestException(`Column "${colName}" does not exist`);
        }
        sql = `ALTER TABLE ${qualified} DROP COLUMN ${quotePgIdent(colName)};`;
      } else if (body.action === 'DROP_TABLE') {
        if (!body.confirmDestructive || body.confirmTableName !== meta.name) {
          throw new BadRequestException(
            `Destructive confirmation and matching table name "${meta.name}" are required to drop a table`,
          );
        }
        sql = `DROP TABLE ${qualified};`;
      } else {
        throw new BadRequestException('Unsupported alter action');
      }

      await client.query(sql);
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_schema_changed',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: {
        operation: body.action,
        schema: schemaName,
        table: tableName,
      },
    });

    return { executed: true, sql };
  }

  async executeSql(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: {
      sql?: string;
      mode?: 'READ_ONLY' | 'WRITE';
      confirmWrite?: boolean;
      runId?: string;
      timeoutMs?: number;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const sqlText = typeof body.sql === 'string' ? body.sql.trim() : '';
    if (!sqlText) {
      throw new BadRequestException('SQL query must not be empty');
    }
    if (sqlText.length > STUDIO_LIMITS.MAX_SQL_LENGTH) {
      throw new BadRequestException(`SQL exceeds maximum length of ${STUDIO_LIMITS.MAX_SQL_LENGTH} characters`);
    }

    const mode = body.mode === 'WRITE' ? 'WRITE' : 'READ_ONLY';
    const command = /^[a-z]+/i.exec(sqlText)?.[0]?.toUpperCase();
    const readCommands = ['SELECT', 'WITH', 'VALUES', 'TABLE', 'SHOW', 'EXPLAIN'];
    const writeCommands = ['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'COMMENT', 'GRANT', 'REVOKE'];
    if (!command || !(readCommands.includes(command) || (mode === 'WRITE' && writeCommands.includes(command)))) {
      throw new BadRequestException('Start the query with a supported SQL statement. Studio manages transactions and session settings.');
    }
    if (mode === 'WRITE' && !body.confirmWrite) {
      throw new BadRequestException('Explicit write-mode confirmation is required to execute write SQL');
    }

    const runId =
      typeof body.runId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.runId)
        ? body.runId
        : randomUUID();

    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    const startedAt = Date.now();
    let status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT' = 'SUCCEEDED';
    let rowCount = 0;
    let errorCode: string | null = null;

    try {
      const result = await this.withStudioTx(
        ctx,
        {
          readOnly: mode === 'READ_ONLY',
          timeoutMs: body.timeoutMs,
          runId,
          actorUserId: userId,
          discardAfterUse: true,
        },
        async (client) => {
          let lastRes: {
            command?: string;
            fields?: Array<{ name: string; dataTypeID: number }>;
            rows?: Record<string, unknown>[];
            rowCount?: number | null;
          };
          let truncatedByCursor = false;

          if (mode === 'READ_ONLY') {
            const sqlBody = sqlText.replace(/;\s*$/, '');
            await client.query('SAVEPOINT dc_cur_sp');
            try {
              await client.query(singleStatement(`DECLARE dc_studio_cur NO SCROLL CURSOR FOR ${sqlBody}`));
              const fetchRes = await client.query(
                `FETCH ${STUDIO_LIMITS.MAX_SQL_ROWS + 1} FROM dc_studio_cur`,
              );
              await client.query('CLOSE dc_studio_cur');
              await client.query('RELEASE SAVEPOINT dc_cur_sp');
              const fetched = fetchRes.rows ?? [];
              if (fetched.length > STUDIO_LIMITS.MAX_SQL_ROWS) {
                truncatedByCursor = true;
              }
              lastRes = {
                command: 'SELECT',
                fields: fetchRes.fields,
                rows: fetched.slice(0, STUDIO_LIMITS.MAX_SQL_ROWS),
                rowCount: Math.min(fetched.length, STUDIO_LIMITS.MAX_SQL_ROWS),
              };
            } catch (curErr) {
              const code = (curErr as { code?: string })?.code;
              // Fall back to Extended Query Protocol only for non-cursorable single statements (e.g. SHOW/EXPLAIN)
              if (code === '42601' || code === '0A000') {
                await client.query('ROLLBACK TO SAVEPOINT dc_cur_sp');
                await client.query('RELEASE SAVEPOINT dc_cur_sp');
                lastRes = await client.query(singleStatement(sqlText));
              } else {
                throw curErr;
              }
            }
          } else {
            lastRes = await client.query(singleStatement(sqlText));
          }

          const allRows = lastRes?.rows ?? [];
          const fields = (lastRes?.fields ?? []).map((f: { name: string; dataTypeID: number }) => ({
            name: f.name,
            dataTypeID: f.dataTypeID,
          }));

          const boundedRows: Record<string, unknown>[] = [];
          let byteCount = 2;
          let truncated = truncatedByCursor;

          for (let i = 0; i < allRows.length; i += 1) {
            if (boundedRows.length >= STUDIO_LIMITS.MAX_SQL_ROWS) {
              truncated = true;
              break;
            }
            const formatted: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(allRows[i] as Record<string, unknown>)) {
              formatted[k] = formatValueForJson(v);
            }
            const rowBytes = Buffer.byteLength(JSON.stringify(formatted), 'utf8') + 1;
            if (byteCount + rowBytes > STUDIO_LIMITS.MAX_RESPONSE_BYTES) {
              truncated = true;
              break;
            }
            byteCount += rowBytes;
            boundedRows.push(formatted);
          }

          return {
            command: lastRes?.command ?? 'OK',
            fields,
            rows: boundedRows,
            rowCount:
              typeof lastRes?.rowCount === 'number' ? lastRes.rowCount : boundedRows.length,
            returnedRowCount: boundedRows.length,
            truncated,
          };
        },
      );

      rowCount = result.returnedRowCount;
      const durationMs = Date.now() - startedAt;
      await this.recordHistoryAndAudit(workspaceId, databaseId, userId, {
        mode,
        status,
        durationMs,
        rowCount,
        errorCode: null,
      });

      return {
        runId,
        mode,
        durationMs,
        ...result,
      };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const pgErr = err as { code?: string; message?: string };
      errorCode = typeof pgErr?.code === 'string' ? pgErr.code : 'EXECUTION_ERROR';

      if (errorCode === '57014') {
        const msg = String(pgErr?.message ?? '').toLowerCase();
        status = msg.includes('canceling statement due to user request') ? 'CANCELLED' : 'TIMED_OUT';
      } else {
        status = 'FAILED';
      }

      await this.recordHistoryAndAudit(workspaceId, databaseId, userId, {
        mode,
        status,
        durationMs,
        rowCount: 0,
        errorCode,
      });

      if (err instanceof ConflictException || err instanceof BadRequestException) {
        throw err;
      }
      throw new BadRequestException({
        message: pgErr?.message || 'SQL execution failed',
        code: errorCode,
        status,
        durationMs,
        runId,
      });
    }
  }

  private async recordHistoryAndAudit(
    workspaceId: string,
    databaseId: string,
    actorUserId: string,
    entry: {
      mode: 'READ_ONLY' | 'WRITE';
      status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT';
      durationMs: number;
      rowCount: number;
      errorCode: string | null;
    },
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await tx.databaseQueryHistory.create({
        data: {
          workspaceId,
          databaseId,
          actorUserId,
          mode: entry.mode,
          status: entry.status,
          durationMs: entry.durationMs,
          rowCount: entry.rowCount,
          errorCode: entry.errorCode,
        },
      });

      // Bound query history per database
      const overflow = await tx.databaseQueryHistory.findMany({
        where: { workspaceId, databaseId },
        orderBy: { createdAt: 'desc' },
        skip: STUDIO_LIMITS.MAX_HISTORY_ROWS,
        select: { id: true },
      });
      if (overflow.length > 0) {
        await tx.databaseQueryHistory.deleteMany({
          where: { id: { in: overflow.map((o) => o.id) } },
        });
      }

      await this.audit.record(tx, {
        workspaceId,
        actorUserId,
        action: 'database.studio_sql_executed',
        targetType: 'database_instance',
        targetId: databaseId,
        metadata: {
          mode: entry.mode,
          status: entry.status,
          durationMs: entry.durationMs,
          rowCount: entry.rowCount,
          errorCode: entry.errorCode,
        },
      });
    });
  }

  async cancelSql(userId: string, workspaceId: string, databaseId: string, runId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const active = this.activeRuns.get(runId);
    if (
      !active ||
      active.workspaceId !== workspaceId ||
      active.databaseId !== databaseId ||
      active.actorUserId !== userId
    ) {
      return { cancelled: false, reason: 'Query is no longer running or belongs to another user' };
    }

    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    const cancelled = await cancelStudioClient(ctx.host, ctx.port, active.client);
    return { cancelled, runId };
  }

  async listQueryHistory(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    await this.resolveStudioDb(workspaceId, databaseId);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.databaseQueryHistory.findMany({
      where: { workspaceId, databaseId },
      orderBy: { createdAt: 'desc' },
      take: STUDIO_LIMITS.MAX_HISTORY_ROWS,
      select: {
        id: true,
        actorUserId: true,
        mode: true,
        status: true,
        durationMs: true,
        rowCount: true,
        errorCode: true,
        createdAt: true,
      },
    });
  }

  async listSavedQueries(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    await this.resolveStudioDb(workspaceId, databaseId);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.databaseSavedQuery.findMany({
      where: { workspaceId, databaseId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
  }

  async createSavedQuery(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: { name?: string; description?: string; sqlText?: string; mode?: 'READ_ONLY' | 'WRITE' },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    await this.resolveStudioDb(workspaceId, databaseId);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const sqlText = typeof body.sqlText === 'string' ? body.sqlText.trim() : '';
    if (!name || name.length > 80) {
      throw new BadRequestException('Saved query name must be 1–80 characters');
    }
    if (!sqlText || sqlText.length > STUDIO_LIMITS.MAX_SQL_LENGTH) {
      throw new BadRequestException('Saved query SQL must be 1–32768 characters');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const created = await prisma.databaseSavedQuery.create({
      data: {
        workspaceId,
        databaseId,
        createdByUserId: userId,
        name,
        description: body.description?.trim().slice(0, 240) || null,
        sqlText,
        mode: body.mode === 'WRITE' ? 'WRITE' : 'READ_ONLY',
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_saved_query_created',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: { savedQueryId: created.id, mode: created.mode },
    });

    return created;
  }

  async deleteSavedQuery(
    userId: string,
    workspaceId: string,
    databaseId: string,
    queryId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const res = await prisma.databaseSavedQuery.deleteMany({
      where: { id: queryId, workspaceId, databaseId },
    });
    if (res.count === 0) {
      throw new NotFoundException('Saved query not found');
    }
    return { deleted: true };
  }

  async exportCsv(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: { schema?: string; table?: string; sql?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    const csvResult = await this.withStudioTx(ctx, { readOnly: true, discardAfterUse: Boolean(body.sql) }, async (client) => {
      let rows: Record<string, unknown>[] = [];
      let columns: string[] = [];
      let filename = 'export.csv';

      if (body.schema && body.table) {
        const meta = await this.resolveTableMeta(client, body.schema, body.table);
        const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;
        const orderSql =
          meta.primaryKeyColumns.length > 0
            ? `ORDER BY ${meta.primaryKeyColumns.map(quotePgIdent).join(', ')}`
            : '';
        const res = await client.query(
          `SELECT * FROM ${qualified} ${orderSql} LIMIT ${STUDIO_LIMITS.MAX_EXPORT_ROWS}`,
        );
        rows = res.rows;
        columns = meta.columns.map((c) => c.name);
        filename = `${meta.schema}_${meta.name}.csv`;
      } else if (body.sql && body.sql.trim().length > 0) {
        const sql = body.sql.trim().replace(/;\s*$/, '');
        if (sql.length > STUDIO_LIMITS.MAX_SQL_LENGTH) throw new BadRequestException('SQL exceeds maximum length.');
        await client.query(singleStatement(`DECLARE dc_export_cur NO SCROLL CURSOR FOR ${sql}`));
        const res = await client.query(`FETCH ${STUDIO_LIMITS.MAX_EXPORT_ROWS} FROM dc_export_cur`);
        rows = res.rows;
        columns = res.fields.map((field) => field.name);
        filename = `query_export.csv`;
      } else {
        throw new BadRequestException('Either schema+table or sql must be provided for CSV export');
      }

      const headerLine = columns.map((c) => escapeCsvCell(c)).join(',');
      const dataLines = rows.map((row) =>
        columns.map((col) => escapeCsvCell(formatValueForJson(row[col]))).join(','),
      );

      return {
        filename,
        rowCount: rows.length,
        csv: [headerLine, ...dataLines].join('\r\n'),
      };
    });

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'database.studio_csv_exported',
      targetType: 'database_instance',
      targetId: databaseId,
      metadata: { filename: csvResult.filename, rowCount: csvResult.rowCount },
    });

    return csvResult;
  }

  async importCsv(
    userId: string,
    workspaceId: string,
    databaseId: string,
    body: {
      schema: string;
      table: string;
      csvText: string;
      columnMapping?: Record<string, string>;
      previewOnly?: boolean;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const parsed = parseCsvText(body.csvText);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);

    const result = await this.withStudioTx(
      ctx,
      { readOnly: Boolean(body.previewOnly) },
      async (client) => {
        const meta = await this.resolveTableMeta(client, body.schema, body.table);
        if (meta.type !== 'TABLE') {
          throw new BadRequestException('Cannot import CSV into a view');
        }
        const colMap = new Map(meta.columns.map((c) => [c.name, c]));

        // Build mapping: csvHeader -> targetTableColumn
        const mapping: Record<string, string> = {};
        for (const header of parsed.headers) {
          const mapped = body.columnMapping?.[header] ?? header;
          if (mapped && colMap.has(mapped)) {
            mapping[header] = mapped;
          }
        }

        const mappedEntries = Object.entries(mapping);
        if (mappedEntries.length === 0) {
          throw new BadRequestException('No CSV columns matched target table columns');
        }

        const validationErrors: Array<{ row: number; column: string; message: string }> = [];
        const preparedRows: Array<unknown[]> = [];

        for (let rIdx = 0; rIdx < parsed.rows.length; rIdx += 1) {
          const rawRow = parsed.rows[rIdx];
          const values: unknown[] = [];

          for (const [csvHeader, targetCol] of mappedEntries) {
            const hIdx = parsed.headers.indexOf(csvHeader);
            const rawCell = hIdx >= 0 ? (rawRow[hIdx] ?? '') : '';
            const colMeta = colMap.get(targetCol)!;

            if (rawCell === '') {
              if (!colMeta.nullable && !colMeta.defaultValue && !colMeta.isIdentity) {
                validationErrors.push({
                  row: rIdx + 1,
                  column: targetCol,
                  message: `NOT NULL column "${targetCol}" cannot be empty`,
                });
              }
              values.push(null);
              continue;
            }

            if (['integer', 'smallint', 'bigint'].includes(colMeta.dataType)) {
              if (!/^-?\d+$/.test(rawCell.trim())) {
                validationErrors.push({
                  row: rIdx + 1,
                  column: targetCol,
                  message: `Invalid integer "${rawCell}"`,
                });
              }
              values.push(rawCell.trim());
            } else if (['numeric', 'double precision', 'real'].includes(colMeta.dataType)) {
              if (!Number.isFinite(Number(rawCell.trim()))) {
                validationErrors.push({
                  row: rIdx + 1,
                  column: targetCol,
                  message: `Invalid number "${rawCell}"`,
                });
              }
              values.push(rawCell.trim());
            } else if (colMeta.dataType === 'boolean') {
              const lower = rawCell.trim().toLowerCase();
              if (!['true', 'false', '1', '0', 't', 'f', 'yes', 'no'].includes(lower)) {
                validationErrors.push({
                  row: rIdx + 1,
                  column: targetCol,
                  message: `Invalid boolean "${rawCell}"`,
                });
              }
              values.push(['true', '1', 't', 'yes'].includes(lower));
            } else if (['json', 'jsonb'].includes(colMeta.dataType)) {
              try {
                JSON.parse(rawCell);
                values.push(rawCell);
              } catch {
                validationErrors.push({
                  row: rIdx + 1,
                  column: targetCol,
                  message: 'Invalid JSON',
                });
                values.push(rawCell);
              }
            } else {
              values.push(rawCell);
            }
          }
          preparedRows.push(values);
        }

        if (body.previewOnly) {
          return {
            previewOnly: true,
            headers: parsed.headers,
            tableColumns: meta.columns.map((c) => ({
              name: c.name,
              dataType: c.dataType,
              nullable: c.nullable,
            })),
            mapping,
            totalRows: parsed.rows.length,
            sampleRows: parsed.rows.slice(0, 10),
            validationErrors: validationErrors.slice(0, 50),
            valid: validationErrors.length === 0,
          };
        }

        if (validationErrors.length > 0) {
          throw new BadRequestException({
            message: `CSV validation failed with ${validationErrors.length} error(s). No rows were imported.`,
            validationErrors: validationErrors.slice(0, 50),
          });
        }

        const qualified = `${quotePgIdent(meta.schema)}.${quotePgIdent(meta.name)}`;
        const targetColsSql = mappedEntries.map(([, col]) => quotePgIdent(col)).join(', ');
        const placeholders = mappedEntries.map((_, i) => `$${i + 1}`).join(', ');
        const insertSql = `INSERT INTO ${qualified} (${targetColsSql}) VALUES (${placeholders})`;

        for (let i = 0; i < preparedRows.length; i += 1) {
          await client.query(insertSql, preparedRows[i]);
        }

        return {
          previewOnly: false,
          importedRows: preparedRows.length,
          mapping,
        };
      },
    );

    if (!body.previewOnly) {
      const prisma = await this.databaseService.getVerifiedClient();
      await this.audit.record(prisma, {
        workspaceId,
        actorUserId: userId,
        action: 'database.studio_csv_imported',
        targetType: 'database_instance',
        targetId: databaseId,
        metadata: {
          schema: body.schema,
          table: body.table,
          importedRows: 'importedRows' in result ? (result.importedRows ?? 0) : 0,
        },
      });
    }

    return result;
  }

  async getMetrics(userId: string, workspaceId: string, databaseId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const ctx = await this.resolveStudioDb(workspaceId, databaseId);
    const prisma = await this.databaseService.getVerifiedClient();
    const dbRecord = await prisma.databaseInstance.findUnique({
      where: { id: ctx.id },
      select: { allocatedBytes: true, connectionLimit: true },
    });

    return this.withStudioTx(ctx, { readOnly: true }, async (client) => {
      const dbStatsRes = await client.query<{
        size_bytes: string;
        numbackends: number;
        xact_commit: string;
        xact_rollback: string;
        blks_read: string;
        blks_hit: string;
        tup_returned: string;
        tup_fetched: string;
        tup_inserted: string;
        tup_updated: string;
        tup_deleted: string;
      }>(
        `SELECT pg_database_size(current_database())::bigint::text AS size_bytes,
                numbackends,
                xact_commit::text,
                xact_rollback::text,
                blks_read::text,
                blks_hit::text,
                tup_returned::text,
                tup_fetched::text,
                tup_inserted::text,
                tup_updated::text,
                tup_deleted::text
         FROM pg_stat_database
         WHERE datname = current_database()`,
      );

      const stat = dbStatsRes.rows[0];
      const blksHit = Number(stat?.blks_hit ?? '0');
      const blksRead = Number(stat?.blks_read ?? '0');
      const cacheHitRatio =
        blksHit + blksRead > 0 ? Number(((blksHit / (blksHit + blksRead)) * 100).toFixed(2)) : 100;

      const tableSizesRes = await client.query<{
        schema_name: string;
        table_name: string;
        size_bytes: string;
        live_rows: string;
        dead_rows: string;
      }>(
        `SELECT schemaname AS schema_name,
                relname AS table_name,
                pg_total_relation_size(relid)::bigint::text AS size_bytes,
                n_live_tup::bigint::text AS live_rows,
                n_dead_tup::bigint::text AS dead_rows
         FROM pg_stat_user_tables
         ORDER BY pg_total_relation_size(relid) DESC
         LIMIT 20`,
      );

      const extRes = await client.query<{ installed: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements') AS installed`,
      );
      const hasPgStatStatements = Boolean(extRes.rows[0]?.installed);

      return {
        databaseId: ctx.id,
        physicalDatabase: ctx.physicalDatabase,
        sizeBytes: Number(stat?.size_bytes ?? '0'),
        allocatedBytes: Number(dbRecord?.allocatedBytes ?? 0n),
        activeConnections: Number(stat?.numbackends ?? 0),
        connectionLimit: dbRecord?.connectionLimit ?? 5,
        transactions: {
          committed: Number(stat?.xact_commit ?? '0'),
          rolledBack: Number(stat?.xact_rollback ?? '0'),
        },
        cacheHitRatio,
        tuples: {
          returned: Number(stat?.tup_returned ?? '0'),
          fetched: Number(stat?.tup_fetched ?? '0'),
          inserted: Number(stat?.tup_inserted ?? '0'),
          updated: Number(stat?.tup_updated ?? '0'),
          deleted: Number(stat?.tup_deleted ?? '0'),
        },
        tableSizes: tableSizesRes.rows.map((r) => ({
          schema: r.schema_name,
          table: r.table_name,
          sizeBytes: Number(r.size_bytes),
          liveRows: Number(r.live_rows),
          deadRows: Number(r.dead_rows),
        })),
        queryStatsAvailable: hasPgStatStatements,
        queryStatsNote: hasPgStatStatements
          ? null
          : 'pg_stat_statements extension is not enabled on this cluster; showing per-database transaction and table statistics.',
      };
    });
  }
}
