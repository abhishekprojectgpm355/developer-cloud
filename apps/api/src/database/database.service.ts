import { BeforeApplicationShutdown, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  DatabaseClient,
  DatabasePoolMetrics,
  RuntimeIdentity,
  VerifiedPrismaClient,
  createDatabaseClient,
  loadRuntimeDatabaseConfig,
  sanitizeDatabaseError,
} from '@cloud/database';

export type DatabaseHealthCategory =
  | 'DB_OK'
  | 'DB_UNAVAILABLE'
  | 'DB_TIMEOUT'
  | 'DB_AUTH_FAILED'
  | 'DB_IDENTITY_REJECTED'
  | 'DB_SHUTTING_DOWN'
  | 'DB_CHECK_FAILED';

export interface DatabaseReadinessResult {
  readonly ready: boolean;
  readonly category: DatabaseHealthCategory;
}

export const DEFAULT_READINESS_DEADLINE_MS = 2000;

function classifyReadinessError(err: unknown): DatabaseHealthCategory {
  const sanitized = sanitizeDatabaseError(err);
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = sanitized.message;

  if (/DatabaseClient is closed/i.test(msg)) {
    return 'DB_SHUTTING_DOWN';
  }
  if (/Runtime identity mismatch|Failed to verify runtime database identity/i.test(msg)) {
    return 'DB_IDENTITY_REJECTED';
  }
  if (code === '28P01' || code === '28000' || /password authentication failed|no pg_hba\.conf entry/i.test(msg)) {
    return 'DB_AUTH_FAILED';
  }
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ECONNRESET' ||
    code === '57P01' ||
    code === '57P03' ||
    /ECONNREFUSED|ENOTFOUND|ECONNRESET|connect|terminating connection|the database system is starting up/i.test(msg)
  ) {
    return 'DB_UNAVAILABLE';
  }
  if (/timeout|ETIMEDOUT/i.test(msg)) {
    return 'DB_TIMEOUT';
  }
  return 'DB_CHECK_FAILED';
}

/**
 * Single API-process PostgreSQL client provider backed by @cloud/database.
 * Configuration is validated at provider construction; TCP connections are
 * opened lazily on first verified-client acquisition and closed gracefully on
 * module destroy. No raw pg.Pool or unverified PrismaClient is exposed.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy, BeforeApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly db: DatabaseClient;
  private shuttingDown = false;
  private outstandingDbCheck: Promise<DatabaseReadinessResult> | null = null;
  private readinessOperationCount = 0;
  private lastLoggedState: 'unknown' | 'up' | 'down' = 'unknown';
  private lastLoggedCategory: DatabaseHealthCategory | null = null;

  constructor() {
    const config = loadRuntimeDatabaseConfig(process.env);
    this.db = createDatabaseClient(config);
  }

  static createForTesting(client: DatabaseClient): DatabaseService {
    const instance = Object.create(DatabaseService.prototype) as DatabaseService;
    (instance as unknown as { logger: Logger }).logger = new Logger(DatabaseService.name);
    (instance as unknown as { db: DatabaseClient }).db = client;
    (instance as unknown as { shuttingDown: boolean }).shuttingDown = false;
    (instance as unknown as { outstandingDbCheck: Promise<DatabaseReadinessResult> | null }).outstandingDbCheck = null;
    (instance as unknown as { readinessOperationCount: number }).readinessOperationCount = 0;
    (instance as unknown as { lastLoggedState: 'unknown' | 'up' | 'down' }).lastLoggedState = 'unknown';
    (instance as unknown as { lastLoggedCategory: DatabaseHealthCategory | null }).lastLoggedCategory = null;
    return instance;
  }

  getReadinessOperationCount(): number {
    return this.readinessOperationCount;
  }

  hasOutstandingReadinessOperation(): boolean {
    return this.outstandingDbCheck !== null;
  }

  async getVerifiedClient(): Promise<VerifiedPrismaClient> {
    if (this.shuttingDown) {
      throw new Error('DatabaseClient is closed.');
    }
    return this.db.getVerifiedClient();
  }

  async verifyIdentity(): Promise<RuntimeIdentity> {
    if (this.shuttingDown) {
      throw new Error('DatabaseClient is closed.');
    }
    return this.db.verifyRuntimeIdentity();
  }

  getPoolMetrics(): DatabasePoolMetrics {
    return this.db.getPoolMetrics();
  }

  async checkReadiness(deadlineMs: number = DEFAULT_READINESS_DEADLINE_MS): Promise<DatabaseReadinessResult> {
    if (this.shuttingDown || this.db.isClosed) {
      const res: DatabaseReadinessResult = { ready: false, category: 'DB_SHUTTING_DOWN' };
      this.logTransition(res);
      return res;
    }

    if (!this.outstandingDbCheck) {
      this.readinessOperationCount += 1;
      const dbOp = this.runDbReadinessProbe();
      this.outstandingDbCheck = dbOp;
      void dbOp.finally(() => {
        if (this.outstandingDbCheck === dbOp) {
          this.outstandingDbCheck = null;
        }
      });
    }

    const activeOp = this.outstandingDbCheck;
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<DatabaseReadinessResult>((resolve) => {
      timer = setTimeout(() => {
        resolve({ ready: false, category: 'DB_TIMEOUT' });
      }, deadlineMs);
    });

    try {
      const result = await Promise.race([activeOp, timeoutPromise]);
      this.logTransition(result);
      return result;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private async runDbReadinessProbe(): Promise<DatabaseReadinessResult> {
    try {
      const client = await this.db.getVerifiedClient();
      await client.$queryRaw`SELECT 1`;
      if (this.shuttingDown || this.db.isClosed) {
        return { ready: false, category: 'DB_SHUTTING_DOWN' };
      }
      return { ready: true, category: 'DB_OK' };
    } catch (err) {
      return { ready: false, category: classifyReadinessError(err) };
    }
  }

  private logTransition(result: DatabaseReadinessResult): void {
    const nextState = result.ready ? 'up' : 'down';
    if (this.lastLoggedState === nextState && this.lastLoggedCategory === result.category) {
      return;
    }
    this.lastLoggedState = nextState;
    this.lastLoggedCategory = result.category;

    if (result.ready) {
      this.logger.log('Database readiness transitioned to UP (DB_OK).');
    } else {
      this.logger.warn(`Database readiness transitioned to DOWN (${result.category}).`);
    }
  }

  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await this.db.close();
  }
}
