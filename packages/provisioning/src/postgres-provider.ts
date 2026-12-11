import { Client, Pool, type PoolClient } from 'pg';

export type StudioPool = Pool;
export type StudioPoolClient = PoolClient;

export function createStudioPool(opts: {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}): Pool {
  return new Pool({
    host: opts.host,
    port: opts.port,
    database: opts.database,
    user: opts.user,
    password: opts.password,
    max: opts.max ?? 3,
    idleTimeoutMillis: opts.idleTimeoutMillis ?? 15_000,
    connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 5_000,
  });
}

/**
 * Sends a native PostgreSQL wire-protocol CancelRequest packet for an active
 * `PoolClient` query without requiring `pg_signal_backend` or extra DB slots.
 */
export async function cancelStudioClient(
  host: string,
  port: number,
  targetClient: PoolClient,
): Promise<boolean> {
  const internal = targetClient as unknown as {
    activeQuery?: unknown;
    processID?: number | null;
    secretKey?: number | null;
  };
  if (!internal.activeQuery || !internal.processID || !internal.secretKey) {
    return false;
  }

  const cancelHelper = new Client({ host, port });
  return new Promise<boolean>((resolve) => {
    const con = (cancelHelper as unknown as {
      connection: {
        connect: (p: number, h: string) => void;
        cancel: (pid: number, key: number) => void;
        on: (ev: string, cb: () => void) => void;
        end: () => void;
      };
    }).connection;

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      try {
        con.end();
      } catch {
        // ignore
      }
      resolve(ok);
    };

    con.on('error', () => finish(false));
    con.on('connect', () => {
      try {
        con.cancel(internal.processID!, internal.secretKey!);
        setTimeout(() => finish(true), 50);
      } catch {
        finish(false);
      }
    });
    con.connect(port, host);
  });
}
import { encryptCustomerPassword, generateCustomerPassword } from './crypto';
import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisionableResourceType,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

export interface CustomerPostgresConfig {
  host: string;
  port: number;
  adminDatabase: string;
  provisionerUser: string;
  provisionerPassword: string;
}

export function loadCustomerPostgresConfigFromEnv(): CustomerPostgresConfig {
  const host = process.env.CUSTOMER_POSTGRES_HOST?.trim() || '127.0.0.1';
  const port = Number(process.env.CUSTOMER_POSTGRES_PORT ?? '5433');
  const adminDatabase = process.env.CUSTOMER_POSTGRES_ADMIN_DB?.trim() || 'customer_admin';
  const provisionerUser =
    process.env.CUSTOMER_POSTGRES_PROVISIONER_USER?.trim() || 'cust_provisioner';
  const provisionerPassword = process.env.CUSTOMER_POSTGRES_PROVISIONER_PASSWORD?.trim() || '';

  if (!provisionerPassword || !Number.isFinite(port)) {
    throw new ProvisioningError(
      'CUSTOMER_POSTGRES_CONFIG_INVALID',
      'Customer PostgreSQL configuration (CUSTOMER_POSTGRES_PROVISIONER_PASSWORD, CUSTOMER_POSTGRES_PORT) is required',
      false,
    );
  }

  return { host, port, adminDatabase, provisionerUser, provisionerPassword };
}

export function derivePostgresIdentifiers(resourceId: string): {
  physicalDatabase: string;
  ownerRole: string;
  loginRole: string;
  studioRole: string;
} {
  const sanitized = resourceId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!sanitized) {
    throw new ProvisioningError('INVALID_RESOURCE_ID', 'Cannot derive database identifiers', false);
  }
  return {
    physicalDatabase: `dc_db_${sanitized}`.slice(0, 63),
    ownerRole: `dc_own_${sanitized}`.slice(0, 63),
    loginRole: `dc_usr_${sanitized}`.slice(0, 63),
    studioRole: `dc_stu_${sanitized}`.slice(0, 63),
  };
}

export function quoteIdent(ident: string): string {
  if (!/^[a-z0-9_]{3,63}$/.test(ident)) {
    throw new ProvisioningError('INVALID_SQL_IDENTIFIER', `Invalid SQL identifier: ${ident}`, false);
  }
  return `"${ident}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export class PostgresProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'POSTGRESQL';
  readonly displayName = 'PostgreSQL 17 (Customer Cluster)';
  readonly isSimulation = false;
  readonly supportedTypes: readonly ProvisionableResourceType[] = ['POSTGRESQL'];

  private async withAdminClient<T>(
    database: string,
    fn: (client: Client) => Promise<T>,
  ): Promise<T> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const client = new Client({
      host: cfg.host,
      port: cfg.port,
      database,
      user: cfg.provisionerUser,
      password: cfg.provisionerPassword,
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async verifyCustomerConnectivity(
    physicalDatabase: string,
    loginRole: string,
    password: string,
  ): Promise<void> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const client = new Client({
      host: cfg.host,
      port: cfg.port,
      database: physicalDatabase,
      user: loginRole,
      password,
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    try {
      const res = await client.query<{ db: string; usr: string }>(
        'SELECT current_database() AS db, current_user AS usr',
      );
      if (res.rows[0]?.db !== physicalDatabase) {
        throw new ProvisioningError(
          'CONNECTIVITY_VERIFY_FAILED',
          'Customer connectivity check connected to unexpected database',
          true,
        );
      }
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (input.type !== 'POSTGRESQL') {
      throw new ProvisioningError(
        'UNSUPPORTED_RESOURCE_TYPE',
        `PostgresProviderAdapter does not support ${input.type}`,
        false,
      );
    }

    const cfg = loadCustomerPostgresConfigFromEnv();
    const { physicalDatabase, ownerRole, loginRole, studioRole } = derivePostgresIdentifiers(
      input.resourceId,
    );
    const dbIdent = quoteIdent(physicalDatabase);
    const ownIdent = quoteIdent(ownerRole);
    const usrIdent = quoteIdent(loginRole);
    const stuIdent = quoteIdent(studioRole);
    const resourceTag = `dc_resource:${input.resourceId}`;
    const password = generateCustomerPassword();

    // Phase 1: Roles (idempotent)
    await this.withAdminClient(cfg.adminDatabase, async (client) => {
      const ownExists = await client.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = $1',
        [ownerRole],
      );
      if (ownExists.rowCount === 0) {
        await client.query(
          `CREATE ROLE ${ownIdent} WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
        );
      }

      const usrExists = await client.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = $1',
        [loginRole],
      );
      if (usrExists.rowCount === 0) {
        await client.query(
          `CREATE ROLE ${usrIdent} WITH LOGIN PASSWORD ${quoteLiteral(password)} CONNECTION LIMIT 5 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT`,
        );
      } else {
        await client.query(
          `ALTER ROLE ${usrIdent} WITH PASSWORD ${quoteLiteral(password)} CONNECTION LIMIT 5`,
        );
      }

      await client.query(`GRANT ${ownIdent} TO ${usrIdent}`);
      await client.query(`GRANT ${ownIdent} TO ${quoteIdent(cfg.provisionerUser)}`);

      // Phase 2: Database (verify ownership if already present, never adopt foreign DB)
      const dbRow = await client.query<{
        datname: string;
        owner: string;
        comment: string | null;
      }>(
        `SELECT d.datname, pg_get_userbyid(d.datdba) AS owner, shobj_description(d.oid, 'pg_database') AS comment
         FROM pg_database d WHERE d.datname = $1`,
        [physicalDatabase],
      );

      if (dbRow.rowCount && dbRow.rowCount > 0) {
        const existing = dbRow.rows[0];
        if (existing.comment !== resourceTag) {
          throw new ProvisioningError(
            'UNEXPECTED_EXISTING_DATABASE',
            `Database ${physicalDatabase} already exists without matching resource ownership`,
            false,
          );
        }
      } else {
        await client.query(`CREATE DATABASE ${dbIdent} WITH OWNER ${ownIdent}`);
        await client.query(`COMMENT ON DATABASE ${dbIdent} IS ${quoteLiteral(resourceTag)}`);
      }
    });

    // Phase 3: Database & Schema Isolation Grants
    await this.withAdminClient(physicalDatabase, async (client) => {
      await client.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM PUBLIC`);
      await client.query(`GRANT CONNECT, TEMP ON DATABASE ${dbIdent} TO ${usrIdent}`);
      await client.query(`GRANT ALL ON DATABASE ${dbIdent} TO ${ownIdent}`);
      await client.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
      await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${ownIdent}`);
      await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${usrIdent}`);
      await client.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownIdent} IN SCHEMA public GRANT ALL ON TABLES TO ${usrIdent}`,
      );
      await client.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownIdent} IN SCHEMA public GRANT ALL ON SEQUENCES TO ${usrIdent}`,
      );
      await client.query(`ALTER ROLE ${usrIdent} IN DATABASE ${dbIdent} SET role = ${ownIdent}`);
    });

    // Phase 4: Verify live customer connectivity
    await this.verifyCustomerConnectivity(physicalDatabase, loginRole, password);

    const encryptedCredential = encryptCustomerPassword(password);

    return {
      provider: this.providerKey,
      isSimulation: false,
      providerRef: physicalDatabase,
      encryptedCredential,
      metadata: {
        providerMode: 'POSTGRESQL',
        physicalDatabase,
        ownerRole,
        loginRole,
        host: cfg.host,
        port: cfg.port,
        sslMode: 'disable',
        connectionLimit: 5,
        storageLimitMb: input.spec.storageMb ?? 256,
        isolationNote: 'Shared-cluster logical database isolation (non-dedicated CPU/memory)',
        provisionedAt: new Date().toISOString(),
      },
    };
  }

  async rotatePassword(resourceId: string): Promise<{ encryptedCredential: string }> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const { physicalDatabase, loginRole } = derivePostgresIdentifiers(resourceId);
    const newPassword = generateCustomerPassword();

    await this.withAdminClient(cfg.adminDatabase, async (client) => {
      await client.query(
        `ALTER ROLE ${quoteIdent(loginRole)} WITH PASSWORD ${quoteLiteral(newPassword)}`,
      );
    });

    await this.verifyCustomerConnectivity(physicalDatabase, loginRole, newPassword);
    return { encryptedCredential: encryptCustomerPassword(newPassword) };
  }

  /**
   * Provisions or rotates a per-database least-privilege Studio execution role
   * (`dc_stu_*`) strictly scoped to `physicalDatabase` so browser SQL/table
   * operations never use `cloud_app`, `cust_provisioner`, or one-time delivery creds.
   */
  async ensureStudioRole(resourceId: string): Promise<{
    studioRole: string;
    encryptedCredential: string;
  }> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const { physicalDatabase, ownerRole, studioRole } = derivePostgresIdentifiers(resourceId);
    const dbIdent = quoteIdent(physicalDatabase);
    const ownIdent = quoteIdent(ownerRole);
    const stuIdent = quoteIdent(studioRole);
    const password = generateCustomerPassword();

    await this.withAdminClient(cfg.adminDatabase, async (client) => {
      const stuExists = await client.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = $1',
        [studioRole],
      );
      if (stuExists.rowCount === 0) {
        await client.query(
          `CREATE ROLE ${stuIdent} WITH LOGIN PASSWORD ${quoteLiteral(password)} CONNECTION LIMIT 3 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT`,
        );
      } else {
        await client.query(
          `ALTER ROLE ${stuIdent} WITH PASSWORD ${quoteLiteral(password)} CONNECTION LIMIT 3`,
        );
      }
      await client.query(`GRANT ${ownIdent} TO ${stuIdent}`);
    });

    await this.withAdminClient(physicalDatabase, async (client) => {
      await client.query(`GRANT CONNECT, TEMP ON DATABASE ${dbIdent} TO ${stuIdent}`);
      await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${stuIdent}`);
      await client.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownIdent} IN SCHEMA public GRANT ALL ON TABLES TO ${stuIdent}`,
      );
      await client.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownIdent} IN SCHEMA public GRANT ALL ON SEQUENCES TO ${stuIdent}`,
      );
      await client.query(`ALTER ROLE ${stuIdent} IN DATABASE ${dbIdent} SET role = ${ownIdent}`);
    });

    await this.verifyCustomerConnectivity(physicalDatabase, studioRole, password);
    return {
      studioRole,
      encryptedCredential: encryptCustomerPassword(password),
    };
  }

  async inspectDatabase(physicalDatabase: string): Promise<{
    exists: boolean;
    sizeBytes: number;
    activeConnections: number;
  }> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    return this.withAdminClient(cfg.adminDatabase, async (client) => {
      const res = await client.query<{ size_bytes: string; active_conns: number }>(
        `SELECT pg_database_size(d.datname)::text AS size_bytes,
                (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS active_conns
         FROM pg_database d WHERE d.datname = $1`,
        [physicalDatabase],
      );
      if (res.rowCount === 0) {
        return { exists: false, sizeBytes: 0, activeConnections: 0 };
      }
      return {
        exists: true,
        sizeBytes: Number(res.rows[0].size_bytes),
        activeConnections: res.rows[0].active_conns,
      };
    });
  }

  async inspectDatabaseTelemetry(physicalDatabase: string): Promise<{
    exists: boolean;
    sizeBytes: number;
    activeConnections: number;
    maxConnections: number;
    xactCommit: number;
    xactRollback: number;
    cacheHitRatioPct: number | null;
  }> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    return this.withAdminClient(cfg.adminDatabase, async (client) => {
      const res = await client.query<{
        size_bytes: string;
        active_conns: number;
        max_conns: number;
        xact_commit: string;
        xact_rollback: string;
        blks_hit: string;
        blks_read: string;
      }>(
        `SELECT pg_database_size(d.datname)::text AS size_bytes,
                (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS active_conns,
                current_setting('max_connections')::int AS max_conns,
                COALESCE(s.xact_commit, 0)::text AS xact_commit,
                COALESCE(s.xact_rollback, 0)::text AS xact_rollback,
                COALESCE(s.blks_hit, 0)::text AS blks_hit,
                COALESCE(s.blks_read, 0)::text AS blks_read
         FROM pg_database d
         LEFT JOIN pg_stat_database s ON s.datname = d.datname
         WHERE d.datname = $1`,
        [physicalDatabase],
      );
      if (res.rowCount === 0) {
        return {
          exists: false,
          sizeBytes: 0,
          activeConnections: 0,
          maxConnections: 100,
          xactCommit: 0,
          xactRollback: 0,
          cacheHitRatioPct: null,
        };
      }
      const r = res.rows[0]!;
      const hit = Number(r.blks_hit);
      const read = Number(r.blks_read);
      const total = hit + read;
      const cacheHitRatioPct = total > 0 ? Math.round((hit / total) * 10000) / 100 : 100;
      return {
        exists: true,
        sizeBytes: Number(r.size_bytes),
        activeConnections: r.active_conns,
        maxConnections: r.max_conns,
        xactCommit: Number(r.xact_commit),
        xactRollback: Number(r.xact_rollback),
        cacheHitRatioPct,
      };
    });
  }

  async terminateOwnedDatabaseSessions(
    physicalDatabase: string,
    loginRole: string,
    ownerRole: string,
  ): Promise<number> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    return this.withAdminClient(cfg.adminDatabase, async (client) => {
      const res = await client.query<{ terminated: boolean }>(
        `SELECT pg_terminate_backend(pid) AS terminated
         FROM pg_stat_activity
         WHERE datname = $1
           AND pid <> pg_backend_pid()
           AND usename IN ($2, $3)`,
        [physicalDatabase, loginRole, ownerRole],
      );
      return res.rows.filter((r) => r.terminated).length;
    });
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    const cfg = loadCustomerPostgresConfigFromEnv();
    const { physicalDatabase, ownerRole, loginRole, studioRole } = derivePostgresIdentifiers(
      input.resourceId,
    );
    const dbIdent = quoteIdent(physicalDatabase);
    const ownIdent = quoteIdent(ownerRole);
    const usrIdent = quoteIdent(loginRole);
    const stuIdent = quoteIdent(studioRole);
    const resourceTag = `dc_resource:${input.resourceId}`;

    await this.withAdminClient(cfg.adminDatabase, async (client) => {
      const dbRow = await client.query<{ comment: string | null }>(
        `SELECT shobj_description(d.oid, 'pg_database') AS comment FROM pg_database d WHERE d.datname = $1`,
        [physicalDatabase],
      );
      if (dbRow.rowCount && dbRow.rowCount > 0) {
        if (dbRow.rows[0].comment !== resourceTag) {
          throw new ProvisioningError(
            'UNEXPECTED_DATABASE_OWNERSHIP',
            `Refusing to drop database ${physicalDatabase}: ownership tag mismatch`,
            false,
          );
        }
        await client.query(
          'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
          [physicalDatabase],
        );
        await client.query(`DROP DATABASE IF EXISTS ${dbIdent}`);
      }

      await client.query(`DROP ROLE IF EXISTS ${stuIdent}`);
      await client.query(`DROP ROLE IF EXISTS ${usrIdent}`);
      await client.query(`DROP ROLE IF EXISTS ${ownIdent}`);

      const checkDb = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
        physicalDatabase,
      ]);
      const checkRoles = await client.query(
        'SELECT 1 FROM pg_roles WHERE rolname IN ($1, $2, $3)',
        [loginRole, ownerRole, studioRole],
      );
      if ((checkDb.rowCount ?? 0) > 0 || (checkRoles.rowCount ?? 0) > 0) {
        throw new ProvisioningError(
          'DATABASE_CLEANUP_INCOMPLETE',
          `Database ${physicalDatabase} or roles still exist after drop`,
          true,
        );
      }
    });

    return {
      confirmedDeleted: true,
      metadata: {
        providerMode: 'POSTGRESQL',
        deprovisionedRef: physicalDatabase,
        confirmedAt: new Date().toISOString(),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    const { physicalDatabase } = derivePostgresIdentifiers(input.resourceId);
    try {
      const info = await this.inspectDatabase(physicalDatabase);
      return {
        observedState: info.exists ? 'READY' : 'ABSENT',
        metadata: {
          providerMode: 'POSTGRESQL',
          physicalDatabase,
          sizeBytes: info.sizeBytes,
          activeConnections: info.activeConnections,
          reconciledAt: new Date().toISOString(),
        },
      };
    } catch {
      return { observedState: 'UNKNOWN' };
    }
  }
}
