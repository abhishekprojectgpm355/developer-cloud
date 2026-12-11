import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  QUEUE_MAX_ATTEMPTS,
  QUEUE_MAX_JOB_NAME_LENGTH,
  QUEUE_MAX_LEASE_SECONDS,
  QUEUE_MAX_PAYLOAD_BYTES,
} from '@cloud/provisioning';
import { randomBytes } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class QueuesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  private async resolveQueue(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const queue = await prisma.messageQueue.findFirst({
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
    if (queue) return { queue, resource: queue.resource };

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'MESSAGE_QUEUE' },
      include: {
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
    });
    if (!resource) throw new NotFoundException('Message queue not found');
    return { queue: null, resource };
  }

  private async getQueueCounts(queueId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const grouped = await prisma.queueJob.groupBy({
      by: ['status'],
      where: { queueId },
      _count: { _all: true },
    });
    const counts = { waiting: 0, delayed: 0, active: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const g of grouped) {
      const k = g.status.toLowerCase() as keyof typeof counts;
      if (k in counts) counts[k] = g._count._all;
    }
    return counts;
  }

  async listQueues(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: { workspaceId, type: 'MESSAGE_QUEUE', status: { not: 'DELETED' } },
      include: {
        messageQueue: true,
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(
      resources.map(async (r) => ({
        id: r.messageQueue?.id ?? r.id,
        resourceId: r.id,
        workspaceId: r.workspaceId,
        name: r.name,
        slug: r.slug,
        status: r.status,
        isPaused: r.messageQueue?.isPaused ?? false,
        maxDepth: r.messageQueue?.maxDepth ?? 1000,
        maxPayloadBytes: r.messageQueue?.maxPayloadBytes ?? 65536,
        defaultMaxAttempts: r.messageQueue?.defaultMaxAttempts ?? 3,
        defaultBackoffMs: r.messageQueue?.defaultBackoffMs ?? 5000,
        defaultLeaseSeconds: r.messageQueue?.defaultLeaseSeconds ?? 30,
        retentionHours: r.messageQueue?.retentionHours ?? 24,
        counts: r.messageQueue ? await this.getQueueCounts(r.messageQueue.id) : { waiting: 0, delayed: 0, active: 0, completed: 0, failed: 0, cancelled: 0 },
        deliveryModel: 'AT_LEAST_ONCE_POSTGRES_LEASE',
        environment: r.environment ?? null,
        createdAt: r.createdAt,
      })),
    );
  }

  async createQueue(
    userId: string,
    workspaceId: string,
    body: { projectId?: unknown; environmentId?: unknown; name?: unknown },
    idempotencyKey?: string,
  ) {
    return this.resourcesService.createResource(
      userId,
      workspaceId,
      String(body.projectId ?? ''),
      String(body.environmentId ?? ''),
      {
        name: String(body.name ?? ''),
        type: 'MESSAGE_QUEUE',
        provider: 'PLATFORM_DATAPLANE',
        spec: { storageMb: 32 },
      },
      idempotencyKey,
    );
  }

  async getQueue(userId: string, workspaceId: string, queueId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    const counts = queue
      ? await this.getQueueCounts(queue.id)
      : { waiting: 0, delayed: 0, active: 0, completed: 0, failed: 0, cancelled: 0 };
    return {
      id: queue?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      name: resource.name,
      slug: resource.slug,
      status: resource.status,
      isPaused: queue?.isPaused ?? false,
      maxDepth: queue?.maxDepth ?? 1000,
      maxPayloadBytes: queue?.maxPayloadBytes ?? 65536,
      defaultMaxAttempts: queue?.defaultMaxAttempts ?? 3,
      defaultBackoffMs: queue?.defaultBackoffMs ?? 5000,
      defaultLeaseSeconds: queue?.defaultLeaseSeconds ?? 30,
      retentionHours: queue?.retentionHours ?? 24,
      counts,
      deliveryModel: 'AT_LEAST_ONCE_POSTGRES_LEASE',
      environment: resource.environment ?? null,
      createdAt: resource.createdAt,
    };
  }

  async updateQueueConfig(
    userId: string,
    workspaceId: string,
    queueId: string,
    body: {
      defaultMaxAttempts?: unknown;
      defaultBackoffMs?: unknown;
      defaultLeaseSeconds?: unknown;
      retentionHours?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    if (!queue || resource.status !== 'READY') throw new ConflictException('Queue is not ready');

    const data: Record<string, number> = {};
    if (body.defaultMaxAttempts !== undefined) {
      const v = Number(body.defaultMaxAttempts);
      if (!Number.isInteger(v) || v < 1 || v > QUEUE_MAX_ATTEMPTS) {
        throw new BadRequestException(`defaultMaxAttempts must be 1..${QUEUE_MAX_ATTEMPTS}`);
      }
      data.defaultMaxAttempts = v;
    }
    if (body.defaultBackoffMs !== undefined) {
      const v = Number(body.defaultBackoffMs);
      if (!Number.isInteger(v) || v < 100 || v > 300_000) {
        throw new BadRequestException('defaultBackoffMs must be 100..300000');
      }
      data.defaultBackoffMs = v;
    }
    if (body.defaultLeaseSeconds !== undefined) {
      const v = Number(body.defaultLeaseSeconds);
      if (!Number.isInteger(v) || v < 5 || v > QUEUE_MAX_LEASE_SECONDS) {
        throw new BadRequestException(`defaultLeaseSeconds must be 5..${QUEUE_MAX_LEASE_SECONDS}`);
      }
      data.defaultLeaseSeconds = v;
    }
    if (body.retentionHours !== undefined) {
      const v = Number(body.retentionHours);
      if (!Number.isInteger(v) || v < 1 || v > 168) {
        throw new BadRequestException('retentionHours must be 1..168');
      }
      data.retentionHours = v;
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.messageQueue.update({ where: { id: queue.id }, data });
    return this.getQueue(userId, workspaceId, queue.id);
  }

  async setPaused(userId: string, workspaceId: string, queueId: string, isPaused: boolean) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    if (!queue || resource.status !== 'READY') throw new ConflictException('Queue is not ready');
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.messageQueue.update({ where: { id: queue.id }, data: { isPaused } });
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: isPaused ? 'queue.paused' : 'queue.resumed',
      targetType: 'message_queue',
      targetId: queue.id,
      metadata: {},
    });
    return this.getQueue(userId, workspaceId, queue.id);
  }

  async enqueueJob(
    userId: string,
    workspaceId: string,
    queueId: string,
    body: {
      name?: unknown;
      payload?: unknown;
      delaySeconds?: unknown;
      priority?: unknown;
      maxAttempts?: unknown;
      backoffMs?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    if (!queue || resource.status !== 'READY') throw new ConflictException('Queue is not ready');

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > QUEUE_MAX_JOB_NAME_LENGTH) {
      throw new BadRequestException(`Job name must be 1..${QUEUE_MAX_JOB_NAME_LENGTH} characters`);
    }
    const payload = body.payload === undefined ? {} : body.payload;
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException('Job payload must be a JSON object');
    }
    const payloadBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    if (payloadBytes > Math.min(queue.maxPayloadBytes, QUEUE_MAX_PAYLOAD_BYTES)) {
      throw new BadRequestException(`Payload exceeds ${queue.maxPayloadBytes} byte limit`);
    }

    const delaySeconds = body.delaySeconds !== undefined ? Number(body.delaySeconds) : 0;
    if (!Number.isFinite(delaySeconds) || delaySeconds < 0 || delaySeconds > 86400) {
      throw new BadRequestException('delaySeconds must be 0..86400');
    }
    const priority = body.priority !== undefined ? Number(body.priority) : 0;
    if (!Number.isInteger(priority) || priority < -10 || priority > 10) {
      throw new BadRequestException('priority must be an integer between -10 and 10');
    }
    const maxAttempts = body.maxAttempts !== undefined ? Number(body.maxAttempts) : queue.defaultMaxAttempts;
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > QUEUE_MAX_ATTEMPTS) {
      throw new BadRequestException(`maxAttempts must be 1..${QUEUE_MAX_ATTEMPTS}`);
    }
    const backoffMs = body.backoffMs !== undefined ? Number(body.backoffMs) : queue.defaultBackoffMs;
    if (!Number.isInteger(backoffMs) || backoffMs < 100 || backoffMs > 300_000) {
      throw new BadRequestException('backoffMs must be 100..300000');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const activeDepth = await prisma.queueJob.count({
      where: { queueId: queue.id, status: { in: ['WAITING', 'DELAYED', 'ACTIVE'] } },
    });
    if (activeDepth >= queue.maxDepth) {
      throw new ConflictException(`Queue maxDepth (${queue.maxDepth}) reached`);
    }

    const availableAt = new Date(Date.now() + delaySeconds * 1000);
    const status = delaySeconds > 0 ? 'DELAYED' : 'WAITING';
    const job = await prisma.queueJob.create({
      data: {
        workspaceId,
        queueId: queue.id,
        name,
        payloadJson: payload as never,
        payloadBytes,
        status,
        priority,
        maxAttempts,
        backoffMs,
        availableAt,
        createdByUserId: userId,
      },
    });
    return job;
  }

  async listJobs(
    userId: string,
    workspaceId: string,
    queueId: string,
    opts?: { status?: string; name?: string; olderThanHours?: number; page?: number; limit?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) return { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } };

    const prisma = await this.databaseService.getVerifiedClient();
    const page = Math.max(1, Math.floor(opts?.page ?? 1));
    const limit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 20)));
    const status = opts?.status && opts.status !== 'ALL' ? opts.status.toUpperCase() : undefined;
    const name = typeof opts?.name === 'string' && opts.name.trim() ? opts.name.trim() : undefined;
    const olderThanHours =
      typeof opts?.olderThanHours === 'number' && Number.isFinite(opts.olderThanHours) && opts.olderThanHours > 0
        ? opts.olderThanHours
        : undefined;
    const cutoff = olderThanHours ? new Date(Date.now() - olderThanHours * 3_600_000) : undefined;

    const where = {
      queueId: queue.id,
      workspaceId,
      ...(status ? { status: status as never } : {}),
      ...(name ? { name: { contains: name } } : {}),
      ...(cutoff ? { createdAt: { lt: cutoff } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.queueJob.count({ where }),
      prisma.queueJob.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          status: true,
          priority: true,
          attempts: true,
          maxAttempts: true,
          payloadBytes: true,
          availableAt: true,
          leaseOwner: true,
          leaseExpiresAt: true,
          startedAt: true,
          completedAt: true,
          failedAt: true,
          durationMs: true,
          errorCode: true,
          errorMessage: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getJob(userId: string, workspaceId: string, queueId: string, jobId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  async claimNextJob(
    userId: string,
    workspaceId: string,
    queueId: string,
    body: { consumerId?: unknown; leaseSeconds?: unknown; jobNames?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    if (!queue || resource.status !== 'READY') throw new ConflictException('Queue is not ready');
    if (queue.isPaused) return { claimed: false, paused: true, job: null };

    const leaseSeconds =
      body.leaseSeconds !== undefined ? Number(body.leaseSeconds) : queue.defaultLeaseSeconds;
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > QUEUE_MAX_LEASE_SECONDS) {
      throw new BadRequestException(`leaseSeconds must be 5..${QUEUE_MAX_LEASE_SECONDS}`);
    }
    const consumerId =
      typeof body.consumerId === 'string' && body.consumerId.trim()
        ? body.consumerId.trim().slice(0, 64)
        : `consumer-${userId.slice(0, 8)}`;

    let jobNames: string[] | null = null;
    if (body.jobNames !== undefined) {
      if (!Array.isArray(body.jobNames) || body.jobNames.length > 20) {
        throw new BadRequestException('jobNames must be an array of up to 20 job names');
      }
      jobNames = body.jobNames
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length > 0 && v.length <= QUEUE_MAX_JOB_NAME_LENGTH);
      if (jobNames.length === 0) {
        return { claimed: false, paused: false, job: null };
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);
    const leaseToken = randomBytes(24).toString('hex');

    const claimed = await prisma.$transaction(async (tx) => {
      // 1. Reclaim any expired ACTIVE leases back to WAITING (or FAILED if attempts exhausted)
      await tx.$executeRaw`
        UPDATE cloud.queue_job
        SET
          status = CASE WHEN attempts >= "maxAttempts" THEN 'FAILED'::cloud."QueueJobStatus" ELSE 'WAITING'::cloud."QueueJobStatus" END,
          "failedAt" = CASE WHEN attempts >= "maxAttempts" THEN ${now} ELSE "failedAt" END,
          "errorCode" = CASE WHEN attempts >= "maxAttempts" THEN 'LEASE_EXPIRED' ELSE "errorCode" END,
          "errorMessage" = CASE WHEN attempts >= "maxAttempts" THEN 'Consumer lease expired before acknowledgement' ELSE "errorMessage" END,
          "leaseToken" = NULL,
          "leaseOwner" = NULL,
          "leaseExpiresAt" = NULL,
          "updatedAt" = ${now}
        WHERE "queueId" = ${queue.id}
          AND status = 'ACTIVE'::cloud."QueueJobStatus"
          AND "leaseExpiresAt" IS NOT NULL
          AND "leaseExpiresAt" <= ${now}
      `;

      // 2. Claim highest-priority available job using FOR UPDATE SKIP LOCKED
      const rows = jobNames
        ? await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM cloud.queue_job
            WHERE "queueId" = ${queue.id}
              AND "workspaceId" = ${workspaceId}
              AND status IN ('WAITING'::cloud."QueueJobStatus", 'DELAYED'::cloud."QueueJobStatus")
              AND "availableAt" <= ${now}
              AND name = ANY(${jobNames}::text[])
            ORDER BY priority DESC, "availableAt" ASC, "createdAt" ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
          `
        : await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM cloud.queue_job
            WHERE "queueId" = ${queue.id}
              AND "workspaceId" = ${workspaceId}
              AND status IN ('WAITING'::cloud."QueueJobStatus", 'DELAYED'::cloud."QueueJobStatus")
              AND "availableAt" <= ${now}
            ORDER BY priority DESC, "availableAt" ASC, "createdAt" ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
          `;
      if (rows.length === 0) return null;

      return tx.queueJob.update({
        where: { id: rows[0]!.id },
        data: {
          status: 'ACTIVE',
          attempts: { increment: 1 },
          leaseToken,
          leaseOwner: consumerId,
          leaseExpiresAt,
          startedAt: now,
        },
      });
    });

    if (!claimed) return { claimed: false, paused: false, job: null };
    return { claimed: true, paused: false, job: claimed };
  }

  async renewLease(
    userId: string,
    workspaceId: string,
    queueId: string,
    jobId: string,
    body: { leaseToken?: unknown; leaseSeconds?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const leaseToken = typeof body.leaseToken === 'string' ? body.leaseToken : '';
    const leaseSeconds =
      body.leaseSeconds !== undefined ? Number(body.leaseSeconds) : queue.defaultLeaseSeconds;
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > QUEUE_MAX_LEASE_SECONDS) {
      throw new BadRequestException(`leaseSeconds must be 5..${QUEUE_MAX_LEASE_SECONDS}`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'ACTIVE' || !job.leaseToken || job.leaseToken !== leaseToken) {
      throw new ConflictException('Invalid or stale leaseToken');
    }

    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000);
    return prisma.queueJob.update({
      where: { id: job.id },
      data: { leaseExpiresAt },
    });
  }

  async acknowledgeJob(
    userId: string,
    workspaceId: string,
    queueId: string,
    jobId: string,
    body: { leaseToken?: unknown; result?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const leaseToken = typeof body.leaseToken === 'string' ? body.leaseToken : '';

    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status === 'COMPLETED' && job.leaseToken === leaseToken) {
      return job; // idempotent completion
    }
    if (job.status !== 'ACTIVE' || !job.leaseToken || job.leaseToken !== leaseToken) {
      throw new ConflictException('Invalid or expired leaseToken; cannot acknowledge');
    }
    if (job.leaseExpiresAt && job.leaseExpiresAt <= new Date()) {
      throw new ConflictException('Lease has already expired');
    }

    const now = new Date();
    const durationMs = job.startedAt ? Math.max(1, now.getTime() - job.startedAt.getTime()) : null;
    return prisma.queueJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        completedAt: now,
        durationMs,
        resultJson: (body.result ?? {}) as never,
        leaseExpiresAt: null,
      },
    });
  }

  async failJob(
    userId: string,
    workspaceId: string,
    queueId: string,
    jobId: string,
    body: { leaseToken?: unknown; errorCode?: unknown; errorMessage?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const leaseToken = typeof body.leaseToken === 'string' ? body.leaseToken : '';

    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'ACTIVE' || !job.leaseToken || job.leaseToken !== leaseToken) {
      throw new ConflictException('Invalid or stale leaseToken');
    }

    const now = new Date();
    const shouldRetry = job.attempts < job.maxAttempts;
    const delayMs = Math.min(3_600_000, job.backoffMs * Math.pow(2, Math.max(0, job.attempts - 1)));
    const nextAvailable = new Date(now.getTime() + delayMs);

    return prisma.queueJob.update({
      where: { id: job.id },
      data: {
        status: shouldRetry ? 'DELAYED' : 'FAILED',
        availableAt: shouldRetry ? nextAvailable : job.availableAt,
        failedAt: shouldRetry ? null : now,
        errorCode: typeof body.errorCode === 'string' ? body.errorCode.slice(0, 64) : 'CONSUMER_FAILED',
        errorMessage:
          typeof body.errorMessage === 'string'
            ? body.errorMessage.slice(0, 500)
            : 'Consumer reported failure',
        leaseToken: null,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
  }

  async retryJob(userId: string, workspaceId: string, queueId: string, jobId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'FAILED') {
      throw new ConflictException('Only FAILED jobs can be retried');
    }
    return prisma.queueJob.update({
      where: { id: job.id },
      data: {
        status: 'WAITING',
        attempts: 0,
        availableAt: new Date(),
        failedAt: null,
        errorCode: null,
        errorMessage: null,
        leaseToken: null,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
  }

  async cancelJob(userId: string, workspaceId: string, queueId: string, jobId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { queue } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const job = await prisma.queueJob.findFirst({
      where: { id: jobId, queueId: queue.id, workspaceId },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'WAITING' && job.status !== 'DELAYED') {
      throw new ConflictException('Only WAITING or DELAYED jobs can be cancelled');
    }
    return prisma.queueJob.update({
      where: { id: job.id },
      data: { status: 'CANCELLED' },
    });
  }

  async cancelBacklog(
    userId: string,
    workspaceId: string,
    queueId: string,
    body: { name?: unknown; status?: unknown; olderThanHours?: unknown; confirm?: unknown; reason?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (body?.confirm !== true) {
      throw new BadRequestException('Explicit confirmation (confirm: true) is required to cancel queue backlog');
    }
    const { queue, resource } = await this.resolveQueue(workspaceId, queueId);
    if (!queue) throw new NotFoundException('Queue not found');

    const cleanName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;
    const rawStatus = typeof body.status === 'string' && body.status.trim() ? body.status.trim().toUpperCase() : undefined;
    const allowedStatuses = new Set(['WAITING', 'DELAYED', 'FAILED']);
    if (rawStatus && !allowedStatuses.has(rawStatus)) {
      throw new BadRequestException('status filter for backlog cancellation must be WAITING, DELAYED, or FAILED');
    }
    const olderThanHours =
      body.olderThanHours !== undefined && body.olderThanHours !== null && body.olderThanHours !== ''
        ? Number(body.olderThanHours)
        : undefined;
    if (olderThanHours !== undefined && (!Number.isFinite(olderThanHours) || olderThanHours <= 0)) {
      throw new BadRequestException('olderThanHours must be a positive number');
    }
    const cutoff = olderThanHours ? new Date(Date.now() - olderThanHours * 3_600_000) : undefined;
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 240) : null;

    const prisma = await this.databaseService.getVerifiedClient();
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.queueJob.updateMany({
        where: {
          queueId: queue.id,
          workspaceId,
          status: rawStatus ? (rawStatus as never) : { in: ['WAITING', 'DELAYED'] },
          ...(cleanName ? { name: cleanName } : {}),
          ...(cutoff ? { createdAt: { lt: cutoff } } : {}),
        },
        data: { status: 'CANCELLED' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'queue.backlog_cancelled',
        targetType: 'resource',
        targetId: resource.id,
        metadata: {
          queueId: queue.id,
          name: cleanName ?? null,
          status: rawStatus ?? 'WAITING,DELAYED',
          olderThanHours: olderThanHours ?? null,
          cancelledCount: updated.count,
          reason,
        },
      });
      return updated.count;
    });

    return { queueId: queue.id, cancelledCount: result };
  }

  async deleteQueue(
    userId: string,
    workspaceId: string,
    queueId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveQueue(workspaceId, queueId);
    if (typeof confirmName !== 'string' || confirmName.trim() !== resource.name) {
      throw new BadRequestException(`confirmName must match "${resource.name}"`);
    }
    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }
}
