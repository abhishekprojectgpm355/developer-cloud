import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';
import {
  APPROVED_DATABASE_NAME,
  APPROVED_DATABASE_SCHEMA,
  APPROVED_RUNTIME_ROLE,
  RuntimeDatabaseConfig,
  buildPostgresUrl,
  sanitizeDatabaseError,
  validateRuntimeDatabaseConfig,
} from './config';

export interface RuntimeIdentity {
  readonly database: string;
  readonly sessionUser: string;
  readonly currentUser: string;
  readonly schema: string;
}

export interface DatabasePoolMetrics {
  readonly totalCount: number;
  readonly idleCount: number;
  readonly waitingCount: number;
}

export type VerifiedPrismaClient = Omit<
  PrismaClient,
  '$extends' | '$queryRawUnsafe' | '$executeRawUnsafe' | '$connect' | '$disconnect' | '$on' | '$use'
>;

export interface DatabaseClient {
  readonly isClosed: boolean;
  readonly isIdentityVerified: boolean;
  getPoolMetrics(): DatabasePoolMetrics;
  verifyRuntimeIdentity(): Promise<RuntimeIdentity>;
  getVerifiedClient(): Promise<VerifiedPrismaClient>;
  close(): Promise<void>;
}

function buildVerifiedPrismaFacade(rawPrisma: PrismaClient): VerifiedPrismaClient {
  const facade: Record<string, unknown> = {
    $queryRaw: rawPrisma.$queryRaw.bind(rawPrisma),
    $executeRaw: rawPrisma.$executeRaw.bind(rawPrisma),
    $transaction: rawPrisma.$transaction.bind(rawPrisma),
  };

  for (const key of Object.keys(rawPrisma)) {
    if (key.startsWith('$') || key.startsWith('_')) {
      continue;
    }
    const prop = (rawPrisma as unknown as Record<string, unknown>)[key];
    if (prop !== null && typeof prop === 'object') {
      facade[key] = prop;
    }
  }

  return Object.freeze(facade) as unknown as VerifiedPrismaClient;
}

function isKnownTransientConnectivityFailure(err: unknown): boolean {
  let current: unknown = err;
  let depth = 0;
  while (current !== null && current !== undefined && depth < 5) {
    const code = typeof current === 'object' && 'code' in current ? String((current as { code?: unknown }).code) : '';
    if (
      code === 'ECONNREFUSED' ||
      code === 'ENOTFOUND' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNRESET' ||
      code === 'EAI_AGAIN' ||
      code === 'P1001' ||
      code === 'P1002' ||
      code === '57P01' ||
      code === '57P02' ||
      code === '57P03'
    ) {
      return true;
    }
    const msg = current instanceof Error ? current.message : String(current);
    if (
      /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|Can't reach database server|the database system is starting up|terminating connection due to administrator command/i.test(
        msg
      )
    ) {
      return true;
    }
    current = typeof current === 'object' && 'cause' in current ? (current as { cause?: unknown }).cause : undefined;
    depth += 1;
  }
  return false;
}

/**
 * Creates a single bounded pg.Pool kept private inside this DatabaseClient
 * closure and attaches it to PrismaClient via @prisma/adapter-pg
 * (disposeExternalPool=false).
 *
 * Runtime identity verification runs once per client lifecycle via a
 * single-flight shared promise before getVerifiedClient() returns the native
 * VerifiedPrismaClient facade (preserving native PrismaPromise and array
 * $transaction semantics without async method wrappers or Proxy forwarding).
 *
 * Shutdown order: disconnect PrismaClient first, then drain and end pg.Pool
 * inside try/finally so pool.end() executes at most once even if $disconnect() fails.
 */
export function createDatabaseClient(config: RuntimeDatabaseConfig): DatabaseClient {
  const validated = validateRuntimeDatabaseConfig(config);
  const connectionString = buildPostgresUrl(validated);
  const secrets = [validated.password];

  const pool = new Pool({
    connectionString,
    max: validated.poolMax,
    connectionTimeoutMillis: validated.connectionTimeoutMillis,
    idleTimeoutMillis: validated.idleTimeoutMillis,
    options: `-c search_path=${validated.schema}`,
  });

  const adapter = new PrismaPg(pool, { schema: validated.schema });
  const rawPrisma = new PrismaClient({ adapter });

  let closed = false;
  let poolEnded = false;
  let closePromise: Promise<void> | null = null;
  let identityPromise: Promise<RuntimeIdentity> | null = null;
  let identityVerified = false;
  let verifiedFacade: VerifiedPrismaClient | null = null;

  async function close(): Promise<void> {
    if (closePromise) {
      return closePromise;
    }
    closed = true;
    verifiedFacade = null;
    closePromise = (async () => {
      const errors: Error[] = [];
      try {
        await rawPrisma.$disconnect();
      } catch (err) {
        errors.push(sanitizeDatabaseError(err, secrets));
      } finally {
        if (!poolEnded) {
          poolEnded = true;
          try {
            await pool.end();
          } catch (err) {
            errors.push(sanitizeDatabaseError(err, secrets));
          }
        }
      }

      if (errors.length === 1) {
        throw errors[0];
      }
      if (errors.length > 1) {
        throw new AggregateError(errors, 'Multiple errors occurred while closing DatabaseClient.');
      }
    })();
    return closePromise;
  }

  async function verifyRuntimeIdentity(): Promise<RuntimeIdentity> {
    if (closed) {
      throw new Error('DatabaseClient is closed.');
    }
    if (identityPromise) {
      return identityPromise;
    }

    let currentAttempt!: Promise<RuntimeIdentity>;
    currentAttempt = (async () => {
      try {
        const rows = await rawPrisma.$queryRaw<Array<{
          db: string;
          session_user: string;
          current_user: string;
          current_schema: string;
        }>>`SELECT current_database()::text AS db, session_user::text AS session_user, current_user::text AS current_user, current_schema()::text AS current_schema`;

        const row = rows[0];
        if (!row) {
          throw new Error('Failed to verify runtime database identity: empty result.');
        }

        if (
          row.db !== APPROVED_DATABASE_NAME ||
          row.session_user !== APPROVED_RUNTIME_ROLE ||
          row.current_user !== APPROVED_RUNTIME_ROLE ||
          row.current_schema !== APPROVED_DATABASE_SCHEMA
        ) {
          throw new Error(
            `Runtime identity mismatch: db=${row.db}, session_user=${row.session_user}, current_user=${row.current_user}, schema=${row.current_schema}`
          );
        }

        if (closed) {
          throw new Error('DatabaseClient is closed.');
        }

        identityVerified = true;
        return {
          database: row.db,
          sessionUser: row.session_user,
          currentUser: row.current_user,
          schema: row.current_schema,
        };
      } catch (err) {
        identityVerified = false;
        if (identityPromise === currentAttempt) {
          identityPromise = null;
        }
        if (closed || !isKnownTransientConnectivityFailure(err)) {
          await close().catch(() => undefined);
        }
        throw sanitizeDatabaseError(err, secrets);
      }
    })();

    identityPromise = currentAttempt;
    return currentAttempt;
  }

  async function getVerifiedClient(): Promise<VerifiedPrismaClient> {
    if (closed) {
      throw new Error('DatabaseClient is closed.');
    }
    await verifyRuntimeIdentity();
    if (closed) {
      throw new Error('DatabaseClient is closed.');
    }
    if (!verifiedFacade) {
      verifiedFacade = buildVerifiedPrismaFacade(rawPrisma);
    }
    return verifiedFacade;
  }

  function getPoolMetrics(): DatabasePoolMetrics {
    return Object.freeze({
      totalCount: pool.totalCount,
      idleCount: pool.idleCount,
      waitingCount: pool.waitingCount,
    });
  }

  return Object.freeze({
    get isClosed(): boolean {
      return closed;
    },
    get isIdentityVerified(): boolean {
      return identityVerified;
    },
    getPoolMetrics,
    verifyRuntimeIdentity,
    getVerifiedClient,
    close,
  });
}
