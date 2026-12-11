import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CACHE_MAX_TTL_SECONDS,
  CACHE_MAX_VALUE_BYTES,
  ProvisioningError,
  validateCacheKey,
  validateCacheTtl,
} from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class CacheService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  private async resolveCache(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const cache = await prisma.cacheInstance.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrResourceId }, { resourceId: idOrResourceId }],
      },
      include: {
        resource: {
          include: {
            environment: {
              select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
            },
          },
        },
      },
    });
    if (cache) return { cache, resource: cache.resource };

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'CACHE_INSTANCE' },
      include: {
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
    });
    if (!resource) throw new NotFoundException('Cache instance not found');
    return { cache: null, resource };
  }

  private serializeCache(
    resource: {
      id: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name: string;
      slug: string;
      status: string;
      provider: string;
      isSimulation: boolean;
      createdAt: Date;
      updatedAt: Date;
      environment?: unknown;
    },
    cache: {
      id: string;
      maxKeys: number;
      maxMemoryBytes: bigint;
      defaultTtlSeconds: number;
      evictionPolicy: string;
      keyCount: number;
      usedBytes: bigint;
      hitCount: bigint;
      missCount: bigint;
      opCount: bigint;
      expiredCount: bigint;
      evictedCount: bigint;
    } | null,
  ) {
    return {
      id: cache?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      status: resource.status,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      maxKeys: cache?.maxKeys ?? 1000,
      maxMemoryBytes: cache ? Number(cache.maxMemoryBytes) : 16 * 1024 * 1024,
      defaultTtlSeconds: cache?.defaultTtlSeconds ?? 3600,
      evictionPolicy: cache?.evictionPolicy ?? 'VOLATILE_LRU',
      keyCount: cache?.keyCount ?? 0,
      usedBytes: cache ? Number(cache.usedBytes) : 0,
      hitCount: cache ? Number(cache.hitCount) : 0,
      missCount: cache ? Number(cache.missCount) : 0,
      opCount: cache ? Number(cache.opCount) : 0,
      expiredCount: cache ? Number(cache.expiredCount) : 0,
      evictedCount: cache ? Number(cache.evictedCount) : 0,
      dataPlaneNote:
        'Isolated authenticated HTTP API cache with TTL and eviction policies (native Redis wire protocol is not supported).',
      environment: resource.environment ?? null,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  async listCaches(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: { workspaceId, type: 'CACHE_INSTANCE', status: { not: 'DELETED' } },
      include: {
        cacheInstance: true,
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return resources.map((r) => this.serializeCache(r, r.cacheInstance));
  }

  async createCache(
    userId: string,
    workspaceId: string,
    body: { projectId?: unknown; environmentId?: unknown; name?: unknown; memoryMb?: unknown },
    idempotencyKey?: string,
  ) {
    const memoryMb = body.memoryMb !== undefined ? Number(body.memoryMb) : 16;
    return this.resourcesService.createResource(
      userId,
      workspaceId,
      String(body.projectId ?? ''),
      String(body.environmentId ?? ''),
      {
        name: String(body.name ?? ''),
        type: 'CACHE_INSTANCE',
        provider: 'PLATFORM_DATAPLANE',
        spec: { memoryMb: 0 },
      },
      idempotencyKey,
    );
  }

  async getCache(userId: string, workspaceId: string, cacheId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    return this.serializeCache(resource, cache);
  }

  async updateConfig(
    userId: string,
    workspaceId: string,
    cacheId: string,
    body: { defaultTtlSeconds?: unknown; maxKeys?: unknown; evictionPolicy?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    const data: { defaultTtlSeconds?: number; maxKeys?: number; evictionPolicy?: string } = {};
    if (body.defaultTtlSeconds !== undefined) {
      const ttl = Number(body.defaultTtlSeconds);
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > CACHE_MAX_TTL_SECONDS) {
        throw new BadRequestException(`defaultTtlSeconds must be 1..${CACHE_MAX_TTL_SECONDS}`);
      }
      data.defaultTtlSeconds = ttl;
    }
    if (body.maxKeys !== undefined) {
      const mk = Number(body.maxKeys);
      if (!Number.isInteger(mk) || mk < 10 || mk > 10_000) {
        throw new BadRequestException('maxKeys must be 10..10000');
      }
      data.maxKeys = mk;
    }
    if (body.evictionPolicy !== undefined) {
      if (body.evictionPolicy !== 'VOLATILE_LRU' && body.evictionPolicy !== 'NO_EVICTION') {
        throw new BadRequestException('evictionPolicy must be VOLATILE_LRU or NO_EVICTION');
      }
      data.evictionPolicy = body.evictionPolicy;
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.cacheInstance.update({ where: { id: cache.id }, data });
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'cache.config_updated',
      targetType: 'cache_instance',
      targetId: cache.id,
      metadata: data,
    });
    return this.getCache(userId, workspaceId, cache.id);
  }

  private async pruneExpiredForCache(cacheId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const now = new Date();
    const expired = await prisma.cacheEntry.findMany({
      where: { cacheId, expiresAt: { lte: now } },
      select: { id: true, sizeBytes: true },
      take: 200,
    });
    if (expired.length === 0) return;
    const freedBytes = expired.reduce((a, e) => a + e.sizeBytes, 0);
    await prisma.$transaction(async (tx) => {
      const del = await tx.cacheEntry.deleteMany({
        where: { id: { in: expired.map((e) => e.id) } },
      });
      if (del.count > 0) {
        await tx.cacheInstance.update({
          where: { id: cacheId },
          data: {
            keyCount: { decrement: del.count },
            usedBytes: { decrement: BigInt(freedBytes) },
            expiredCount: { increment: BigInt(del.count) },
          },
        });
      }
    });
  }

  async listKeys(
    userId: string,
    workspaceId: string,
    cacheId: string,
    opts?: { page?: number; limit?: number; prefix?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    await this.pruneExpiredForCache(cache.id);
    const prisma = await this.databaseService.getVerifiedClient();
    const page = Math.max(1, Math.floor(opts?.page ?? 1));
    const limit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 20)));
    const prefix = (opts?.prefix ?? '').trim();
    const now = new Date();

    const where = {
      cacheId: cache.id,
      workspaceId,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      ...(prefix ? { key: { startsWith: prefix } } : {}),
    };

    const [total, entries] = await Promise.all([
      prisma.cacheEntry.count({ where }),
      prisma.cacheEntry.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          key: true,
          valueType: true,
          sizeBytes: true,
          expiresAt: true,
          updatedAt: true,
        },
      }),
    ]);

    return {
      items: entries.map((e) => ({
        ...e,
        ttlSeconds: e.expiresAt ? Math.max(0, Math.ceil((e.expiresAt.getTime() - Date.now()) / 1000)) : null,
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getEntry(userId: string, workspaceId: string, cacheId: string, rawKey: string) {
    await this.authz.requireMembership(userId, workspaceId);
    let key: string;
    try {
      key = validateCacheKey(rawKey);
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    const prisma = await this.databaseService.getVerifiedClient();
    const entry = await prisma.cacheEntry.findUnique({
      where: { cacheId_key: { cacheId: cache.id, key } },
    });

    const now = new Date();
    if (!entry) {
      await prisma.cacheInstance.update({
        where: { id: cache.id },
        data: { missCount: { increment: 1n }, opCount: { increment: 1n } },
      });
      return { found: false, key, value: null, ttlSeconds: null };
    }

    if (entry.expiresAt && entry.expiresAt <= now) {
      await prisma.$transaction([
        prisma.cacheEntry.delete({ where: { id: entry.id } }),
        prisma.cacheInstance.update({
          where: { id: cache.id },
          data: {
            keyCount: { decrement: 1 },
            usedBytes: { decrement: BigInt(entry.sizeBytes) },
            expiredCount: { increment: 1n },
            missCount: { increment: 1n },
            opCount: { increment: 1n },
          },
        }),
      ]);
      return { found: false, key, value: null, ttlSeconds: null };
    }

    await prisma.$transaction([
      prisma.cacheEntry.update({ where: { id: entry.id }, data: { lastAccessedAt: now } }),
      prisma.cacheInstance.update({
        where: { id: cache.id },
        data: { hitCount: { increment: 1n }, opCount: { increment: 1n } },
      }),
    ]);

    const parsedValue = entry.valueType === 'JSON' ? JSON.parse(entry.valueJson) : entry.valueJson;
    return {
      found: true,
      key: entry.key,
      value: parsedValue,
      valueType: entry.valueType,
      sizeBytes: entry.sizeBytes,
      ttlSeconds: entry.expiresAt ? Math.max(0, Math.ceil((entry.expiresAt.getTime() - now.getTime()) / 1000)) : null,
      expiresAt: entry.expiresAt,
    };
  }

  async setEntry(
    userId: string,
    workspaceId: string,
    cacheId: string,
    body: { key?: unknown; value?: unknown; ttlSeconds?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    let key: string;
    let ttl: number | null;
    try {
      key = validateCacheKey(body.key);
      ttl = validateCacheTtl(body.ttlSeconds, cache.defaultTtlSeconds);
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    if (body.value === undefined) throw new BadRequestException('value is required');
    const isString = typeof body.value === 'string';
    const valueType = isString ? 'STRING' : 'JSON';
    const valueJson = isString ? (body.value as string) : JSON.stringify(body.value);
    const sizeBytes = Buffer.byteLength(valueJson, 'utf8');
    if (sizeBytes > CACHE_MAX_VALUE_BYTES) {
      throw new BadRequestException(`Cache value exceeds ${CACHE_MAX_VALUE_BYTES} byte limit`);
    }

    await this.pruneExpiredForCache(cache.id);
    const prisma = await this.databaseService.getVerifiedClient();
    const expiresAt = ttl !== null ? new Date(Date.now() + ttl * 1000) : null;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.cacheEntry.findUnique({
        where: { cacheId_key: { cacheId: cache.id, key } },
      });
      const freshCache = await tx.cacheInstance.findUniqueOrThrow({ where: { id: cache.id } });
      const deltaBytes = sizeBytes - (existing?.sizeBytes ?? 0);
      const deltaKeys = existing ? 0 : 1;

      if (freshCache.usedBytes + BigInt(deltaBytes) > freshCache.maxMemoryBytes) {
        throw new ConflictException('Cache memory quota exceeded');
      }

      if (!existing && freshCache.keyCount + deltaKeys > freshCache.maxKeys) {
        if (freshCache.evictionPolicy === 'VOLATILE_LRU') {
          const victim = await tx.cacheEntry.findFirst({
            where: { cacheId: cache.id, expiresAt: { not: null } },
            orderBy: { lastAccessedAt: 'asc' },
          });
          if (!victim) throw new ConflictException('Cache maxKeys limit reached and no volatile key to evict');
          await tx.cacheEntry.delete({ where: { id: victim.id } });
          await tx.cacheInstance.update({
            where: { id: cache.id },
            data: {
              keyCount: { decrement: 1 },
              usedBytes: { decrement: BigInt(victim.sizeBytes) },
              evictedCount: { increment: 1n },
            },
          });
        } else {
          throw new ConflictException('Cache maxKeys quota reached (NO_EVICTION)');
        }
      }

      if (existing) {
        await tx.cacheEntry.update({
          where: { id: existing.id },
          data: { valueJson, valueType, sizeBytes, expiresAt, lastAccessedAt: new Date() },
        });
      } else {
        await tx.cacheEntry.create({
          data: {
            workspaceId,
            cacheId: cache.id,
            key,
            valueJson,
            valueType,
            sizeBytes,
            expiresAt,
          },
        });
      }

      await tx.cacheInstance.update({
        where: { id: cache.id },
        data: {
          keyCount: { increment: deltaKeys },
          usedBytes: { increment: BigInt(deltaBytes) },
          opCount: { increment: 1n },
        },
      });
    });

    return { ok: true, key, valueType, sizeBytes, ttlSeconds: ttl, expiresAt };
  }

  async deleteEntry(userId: string, workspaceId: string, cacheId: string, rawKey: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateCacheKey(rawKey);
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.cacheEntry.findUnique({
      where: { cacheId_key: { cacheId: cache.id, key } },
    });
    if (!existing) return { deleted: false, key };

    await prisma.$transaction([
      prisma.cacheEntry.delete({ where: { id: existing.id } }),
      prisma.cacheInstance.update({
        where: { id: cache.id },
        data: {
          keyCount: { decrement: 1 },
          usedBytes: { decrement: BigInt(existing.sizeBytes) },
          opCount: { increment: 1n },
        },
      }),
    ]);
    return { deleted: true, key };
  }

  async existsEntry(userId: string, workspaceId: string, cacheId: string, rawKey: string) {
    const res = await this.getEntry(userId, workspaceId, cacheId, rawKey);
    return { key: res.key, exists: res.found };
  }

  async getTtl(userId: string, workspaceId: string, cacheId: string, rawKey: string) {
    const res = await this.getEntry(userId, workspaceId, cacheId, rawKey);
    return { key: res.key, exists: res.found, ttlSeconds: res.ttlSeconds };
  }

  async expireEntry(
    userId: string,
    workspaceId: string,
    cacheId: string,
    rawKey: string,
    ttlSeconds: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateCacheKey(rawKey);
    const ttl = validateCacheTtl(ttlSeconds, 3600);
    if (ttl === null) throw new BadRequestException('ttlSeconds integer is required');
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    const prisma = await this.databaseService.getVerifiedClient();
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const updated = await prisma.cacheEntry.updateMany({
      where: { cacheId: cache.id, key },
      data: { expiresAt },
    });
    return { updated: updated.count > 0, key, ttlSeconds: ttl, expiresAt };
  }

  async incrEntry(
    userId: string,
    workspaceId: string,
    cacheId: string,
    rawKey: string,
    delta = 1,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateCacheKey(rawKey);
    if (!Number.isInteger(delta)) throw new BadRequestException('delta must be an integer');
    const { cache, resource } = await this.resolveCache(workspaceId, cacheId);
    if (!cache || resource.status !== 'READY') throw new ConflictException('Cache instance is not ready');

    const prisma = await this.databaseService.getVerifiedClient();
    const nextVal = await prisma.$transaction(async (tx) => {
      const existing = await tx.cacheEntry.findUnique({
        where: { cacheId_key: { cacheId: cache.id, key } },
      });
      const current = existing && (!existing.expiresAt || existing.expiresAt > new Date())
        ? Number(existing.valueJson)
        : 0;
      if (!Number.isInteger(current)) {
        throw new ConflictException('Existing key value is not an integer');
      }
      const next = current + delta;
      const valueJson = String(next);
      const sizeBytes = Buffer.byteLength(valueJson, 'utf8');
      if (existing) {
        await tx.cacheEntry.update({
          where: { id: existing.id },
          data: {
            valueJson,
            valueType: 'STRING',
            sizeBytes,
            lastAccessedAt: new Date(),
          },
        });
        await tx.cacheInstance.update({
          where: { id: cache.id },
          data: {
            usedBytes: { increment: BigInt(sizeBytes - existing.sizeBytes) },
            opCount: { increment: 1n },
          },
        });
      } else {
        await tx.cacheEntry.create({
          data: {
            workspaceId,
            cacheId: cache.id,
            key,
            valueJson,
            valueType: 'STRING',
            sizeBytes,
            expiresAt: new Date(Date.now() + cache.defaultTtlSeconds * 1000),
          },
        });
        await tx.cacheInstance.update({
          where: { id: cache.id },
          data: {
            keyCount: { increment: 1 },
            usedBytes: { increment: BigInt(sizeBytes) },
            opCount: { increment: 1n },
          },
        });
      }
      return next;
    });

    return { key, value: nextVal };
  }

  async deleteCache(
    userId: string,
    workspaceId: string,
    cacheId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveCache(workspaceId, cacheId);
    if (typeof confirmName !== 'string' || confirmName.trim() !== resource.name) {
      throw new BadRequestException(`confirmName must match "${resource.name}"`);
    }
    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }
}
