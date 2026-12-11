import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ProvisioningError,
  SCHEDULE_PRESETS,
  computeNextCronRunAt,
  validateCronExpression,
  validateCronTimezone,
} from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class SchedulesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  private async resolveSchedule(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const sched = await prisma.scheduledJob.findFirst({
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
        runs: { orderBy: { startedAt: 'desc' }, take: 20 },
      },
    });
    if (sched) return { sched, resource: sched.resource };

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'SCHEDULED_JOB' },
      include: {
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
    });
    if (!resource) throw new NotFoundException('Scheduled job not found');
    return { sched: null, resource };
  }

  listPresets() {
    return Object.entries(SCHEDULE_PRESETS).map(([key, cronExpression]) => ({
      key,
      cronExpression,
    }));
  }

  async listSchedules(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: { workspaceId, type: 'SCHEDULED_JOB', status: { not: 'DELETED' } },
      include: {
        scheduledJob: {
          include: { runs: { orderBy: { startedAt: 'desc' }, take: 5 } },
        },
        environment: {
          select: { id: true, name: true, slug: true, project: { select: { id: true, name: true, slug: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return resources.map((r) => ({
      id: r.scheduledJob?.id ?? r.id,
      resourceId: r.id,
      workspaceId: r.workspaceId,
      name: r.name,
      slug: r.slug,
      status: r.status,
      cronExpression: r.scheduledJob?.cronExpression ?? '*/5 * * * *',
      timezone: r.scheduledJob?.timezone ?? 'UTC',
      enabled: r.scheduledJob?.enabled ?? false,
      targetType: r.scheduledJob?.targetType ?? 'MESSAGE_QUEUE',
      targetQueueId: r.scheduledJob?.targetQueueId ?? null,
      targetJobName: r.scheduledJob?.targetJobName ?? 'scheduled-task',
      overlapPolicy: r.scheduledJob?.overlapPolicy ?? 'SKIP',
      missedPolicy: r.scheduledJob?.missedPolicy ?? 'SKIP',
      maxRetries: r.scheduledJob?.maxRetries ?? 3,
      timeoutSeconds: r.scheduledJob?.timeoutSeconds ?? 30,
      nextRunAt: r.scheduledJob?.nextRunAt ?? null,
      lastRunAt: r.scheduledJob?.lastRunAt ?? null,
      lastStatus: r.scheduledJob?.lastStatus ?? null,
      recentRuns: r.scheduledJob?.runs ?? [],
      environment: r.environment ?? null,
      createdAt: r.createdAt,
    }));
  }

  async createSchedule(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      preset?: unknown;
      cronExpression?: unknown;
      timezone?: unknown;
      targetType?: unknown;
      targetQueueId?: unknown;
      targetJobName?: unknown;
      targetPayload?: unknown;
    },
    idempotencyKey?: string,
  ) {
    if (body.targetType !== undefined && body.targetType !== 'MESSAGE_QUEUE') {
      throw new BadRequestException(
        'Only MESSAGE_QUEUE targets are supported; arbitrary scripts and unrestricted webhooks are disabled.',
      );
    }

    const rawCron =
      typeof body.preset === 'string' && SCHEDULE_PRESETS[body.preset]
        ? SCHEDULE_PRESETS[body.preset]!
        : body.cronExpression ?? '*/5 * * * *';

    let cronExpression: string;
    let timezone: string;
    try {
      cronExpression = validateCronExpression(rawCron);
      timezone = validateCronTimezone(body.timezone);
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    const prisma = await this.databaseService.getVerifiedClient();
    let targetQueueId: string | null = null;
    if (typeof body.targetQueueId === 'string' && body.targetQueueId.trim()) {
      const q = await prisma.messageQueue.findFirst({
        where: {
          workspaceId,
          OR: [{ id: body.targetQueueId.trim() }, { resourceId: body.targetQueueId.trim() }],
        },
      });
      if (!q) throw new NotFoundException('Target message queue not found in workspace');
      targetQueueId = q.id;
    }

    const nextRunAt = computeNextCronRunAt(cronExpression, timezone, new Date());
    const targetPayloadJson =
      body.targetPayload && typeof body.targetPayload === 'object' && !Array.isArray(body.targetPayload)
        ? body.targetPayload
        : {};

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      String(body.projectId ?? ''),
      String(body.environmentId ?? ''),
      {
        name: String(body.name ?? ''),
        type: 'SCHEDULED_JOB',
        provider: 'PLATFORM_DATAPLANE',
        spec: {
          cronExpression,
          timezone,
          targetQueueId,
          targetJobName:
            typeof body.targetJobName === 'string' && body.targetJobName.trim()
              ? body.targetJobName.trim().slice(0, 80)
              : 'scheduled-task',
          targetPayloadJson,
          nextRunAt: nextRunAt.toISOString(),
        } as never,
      },
      idempotencyKey,
    );
  }

  async getSchedule(userId: string, workspaceId: string, scheduleId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { sched, resource } = await this.resolveSchedule(workspaceId, scheduleId);
    let targetQueueName: string | null = null;
    if (sched?.targetQueueId) {
      const prisma = await this.databaseService.getVerifiedClient();
      const tq = await prisma.messageQueue.findFirst({
        where: { id: sched.targetQueueId, workspaceId },
        include: { resource: { select: { name: true } } },
      });
      targetQueueName = tq?.resource?.name ?? null;
    }
    return {
      id: sched?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      name: resource.name,
      slug: resource.slug,
      status: resource.status,
      cronExpression: sched?.cronExpression ?? '*/5 * * * *',
      timezone: sched?.timezone ?? 'UTC',
      enabled: sched?.enabled ?? false,
      targetType: sched?.targetType ?? 'MESSAGE_QUEUE',
      targetQueueId: sched?.targetQueueId ?? null,
      targetQueueName,
      targetJobName: sched?.targetJobName ?? 'scheduled-task',
      targetPayloadJson: sched?.targetPayloadJson ?? {},
      overlapPolicy: sched?.overlapPolicy ?? 'SKIP',
      missedPolicy: sched?.missedPolicy ?? 'SKIP',
      maxRetries: sched?.maxRetries ?? 3,
      timeoutSeconds: sched?.timeoutSeconds ?? 30,
      nextRunAt: sched?.nextRunAt ?? null,
      lastRunAt: sched?.lastRunAt ?? null,
      lastStatus: sched?.lastStatus ?? null,
      runs: sched?.runs ?? [],
      timezoneNote:
        'Schedules evaluate against the selected IANA timezone using Intl.DateTimeFormat. During DST transitions, skipped wall-clock times advance to the next valid occurrence.',
      environment: resource.environment ?? null,
      createdAt: resource.createdAt,
    };
  }

  async updateSchedule(
    userId: string,
    workspaceId: string,
    scheduleId: string,
    body: {
      cronExpression?: unknown;
      timezone?: unknown;
      targetQueueId?: unknown;
      targetJobName?: unknown;
      targetPayload?: unknown;
      overlapPolicy?: unknown;
      missedPolicy?: unknown;
      maxRetries?: unknown;
      timeoutSeconds?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { sched, resource } = await this.resolveSchedule(workspaceId, scheduleId);
    if (!sched || resource.status !== 'READY') throw new ConflictException('Schedule is not ready');

    const prisma = await this.databaseService.getVerifiedClient();
    let cronExpression = sched.cronExpression;
    let timezone = sched.timezone;
    try {
      if (body.cronExpression !== undefined) cronExpression = validateCronExpression(body.cronExpression);
      if (body.timezone !== undefined) timezone = validateCronTimezone(body.timezone);
    } catch (err) {
      if (err instanceof ProvisioningError) throw new BadRequestException(err.message);
      throw err;
    }

    let targetQueueId = sched.targetQueueId;
    if (typeof body.targetQueueId === 'string') {
      if (!body.targetQueueId.trim()) {
        targetQueueId = null;
      } else {
        const q = await prisma.messageQueue.findFirst({
          where: {
            workspaceId,
            OR: [{ id: body.targetQueueId.trim() }, { resourceId: body.targetQueueId.trim() }],
          },
        });
        if (!q) throw new NotFoundException('Target message queue not found');
        targetQueueId = q.id;
      }
    }

    const nextRunAt = computeNextCronRunAt(cronExpression, timezone, new Date());
    await prisma.scheduledJob.update({
      where: { id: sched.id },
      data: {
        cronExpression,
        timezone,
        targetQueueId,
        targetJobName:
          typeof body.targetJobName === 'string' && body.targetJobName.trim()
            ? body.targetJobName.trim().slice(0, 80)
            : sched.targetJobName,
        ...(body.targetPayload !== undefined ? { targetPayloadJson: body.targetPayload as never } : {}),
        ...(body.overlapPolicy === 'SKIP' || body.overlapPolicy === 'ALLOW'
          ? { overlapPolicy: body.overlapPolicy }
          : {}),
        ...(body.missedPolicy === 'SKIP' || body.missedPolicy === 'RUN_ONCE'
          ? { missedPolicy: body.missedPolicy }
          : {}),
        ...(body.maxRetries !== undefined
          ? { maxRetries: Math.min(10, Math.max(1, Math.floor(Number(body.maxRetries)))) }
          : {}),
        ...(body.timeoutSeconds !== undefined
          ? { timeoutSeconds: Math.min(300, Math.max(5, Math.floor(Number(body.timeoutSeconds)))) }
          : {}),
        nextRunAt,
      },
    });
    return this.getSchedule(userId, workspaceId, sched.id);
  }

  async setEnabled(userId: string, workspaceId: string, scheduleId: string, enabled: boolean) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { sched, resource } = await this.resolveSchedule(workspaceId, scheduleId);
    if (!sched || resource.status !== 'READY') throw new ConflictException('Schedule is not ready');
    const prisma = await this.databaseService.getVerifiedClient();
    const nextRunAt = enabled ? computeNextCronRunAt(sched.cronExpression, sched.timezone, new Date()) : sched.nextRunAt;
    await prisma.scheduledJob.update({ where: { id: sched.id }, data: { enabled, nextRunAt } });
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: enabled ? 'schedule.enabled' : 'schedule.disabled',
      targetType: 'scheduled_job',
      targetId: sched.id,
      metadata: {},
    });
    return this.getSchedule(userId, workspaceId, sched.id);
  }

  async runNow(userId: string, workspaceId: string, scheduleId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { sched, resource } = await this.resolveSchedule(workspaceId, scheduleId);
    if (!sched || resource.status !== 'READY') throw new ConflictException('Schedule is not ready');
    if (!sched.targetQueueId) throw new BadRequestException('Configure a targetQueueId before running');

    const prisma = await this.databaseService.getVerifiedClient();
    const queue = await prisma.messageQueue.findFirst({
      where: { id: sched.targetQueueId, workspaceId },
    });
    if (!queue) throw new NotFoundException('Target queue not found in workspace');

    const now = new Date();
    const occurrenceKey = `manual:${now.getTime()}`;
    const result = await prisma.$transaction(async (tx) => {
      const payloadStr = JSON.stringify(sched.targetPayloadJson ?? {});
      const job = await tx.queueJob.create({
        data: {
          workspaceId,
          queueId: queue.id,
          name: sched.targetJobName,
          payloadJson: (sched.targetPayloadJson ?? {}) as never,
          payloadBytes: Buffer.byteLength(payloadStr, 'utf8'),
          status: 'WAITING',
          maxAttempts: sched.maxRetries,
          backoffMs: queue.defaultBackoffMs,
          availableAt: now,
          createdByUserId: userId,
        },
      });
      const run = await tx.scheduledJobRun.create({
        data: {
          workspaceId,
          scheduleId: sched.id,
          occurrenceKey,
          status: 'SUCCEEDED',
          targetQueueJobId: job.id,
          triggeredBy: `USER:${userId}`,
          startedAt: now,
          finishedAt: new Date(),
          durationMs: 1,
        },
      });
      await tx.scheduledJob.update({
        where: { id: sched.id },
        data: { lastRunAt: now, lastStatus: 'SUCCEEDED' },
      });
      return { run, jobId: job.id };
    });
    return result;
  }

  async listRuns(userId: string, workspaceId: string, scheduleId: string, page = 1, limit = 20) {
    await this.authz.requireMembership(userId, workspaceId);
    const { sched } = await this.resolveSchedule(workspaceId, scheduleId);
    if (!sched) return { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } };

    const prisma = await this.databaseService.getVerifiedClient();
    const p = Math.max(1, Math.floor(page));
    const l = Math.min(50, Math.max(1, Math.floor(limit)));
    const [total, items] = await Promise.all([
      prisma.scheduledJobRun.count({ where: { scheduleId: sched.id, workspaceId } }),
      prisma.scheduledJobRun.findMany({
        where: { scheduleId: sched.id, workspaceId },
        orderBy: { startedAt: 'desc' },
        skip: (p - 1) * l,
        take: l,
      }),
    ]);
    return { items, pagination: { page: p, limit: l, total, totalPages: Math.max(1, Math.ceil(total / l)) } };
  }

  async deleteSchedule(
    userId: string,
    workspaceId: string,
    scheduleId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveSchedule(workspaceId, scheduleId);
    if (typeof confirmName !== 'string' || confirmName.trim() !== resource.name) {
      throw new BadRequestException(`confirmName must match "${resource.name}"`);
    }
    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }
}
