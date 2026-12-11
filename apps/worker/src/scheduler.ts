import type { VerifiedPrismaClient } from '@cloud/database';
import { computeNextCronRunAt } from '@cloud/provisioning';

export class ScheduledJobDispatcher {
  constructor(private readonly prisma: VerifiedPrismaClient) {}

  async dispatchDueSchedules(now = new Date()): Promise<number> {
    const due = await this.prisma.scheduledJob.findMany({
      where: {
        enabled: true,
        nextRunAt: { lte: now },
        resource: { status: 'READY', isSimulation: false },
      },
      orderBy: { nextRunAt: 'asc' },
      take: 25,
    });

    let dispatched = 0;
    for (const sched of due) {
      // Deterministic minute-bucket occurrence key prevents duplicate runs across restarts/workers
      const bucket = new Date(Math.floor(sched.nextRunAt.getTime() / 60000) * 60000).toISOString();
      const occurrenceKey = `${sched.id}:${bucket}`;
      const nextRunAt = computeNextCronRunAt(sched.cronExpression, sched.timezone, now);

      try {
        await this.prisma.$transaction(async (tx) => {
          // Unique constraint (scheduleId, occurrenceKey) guarantees at-most-once occurrence creation
          const run = await tx.scheduledJobRun.create({
            data: {
              workspaceId: sched.workspaceId,
              scheduleId: sched.id,
              occurrenceKey,
              status: 'SUCCEEDED',
              triggeredBy: 'SCHEDULER',
              startedAt: now,
            },
          });

          if (!sched.targetQueueId) {
            await tx.scheduledJobRun.update({
              where: { id: run.id },
              data: {
                status: 'FAILED',
                errorMessage: 'No targetQueueId configured',
                finishedAt: new Date(),
              },
            });
            await tx.scheduledJob.update({
              where: { id: sched.id },
              data: { lastRunAt: now, lastStatus: 'FAILED', nextRunAt },
            });
            return;
          }

          const queue = await tx.messageQueue.findFirst({
            where: { id: sched.targetQueueId, workspaceId: sched.workspaceId },
            include: { resource: { select: { status: true } } },
          });
          if (!queue || queue.resource.status !== 'READY') {
            await tx.scheduledJobRun.update({
              where: { id: run.id },
              data: {
                status: 'FAILED',
                errorMessage: 'Target queue not found or not READY in workspace',
                finishedAt: new Date(),
              },
            });
            await tx.scheduledJob.update({
              where: { id: sched.id },
              data: { lastRunAt: now, lastStatus: 'FAILED', nextRunAt },
            });
            return;
          }

          const payloadStr = JSON.stringify(sched.targetPayloadJson ?? {});
          const job = await tx.queueJob.create({
            data: {
              workspaceId: sched.workspaceId,
              queueId: queue.id,
              name: sched.targetJobName || 'scheduled-task',
              payloadJson: (sched.targetPayloadJson ?? {}) as never,
              payloadBytes: Buffer.byteLength(payloadStr, 'utf8'),
              status: 'WAITING',
              priority: 0,
              maxAttempts: sched.maxRetries,
              backoffMs: queue.defaultBackoffMs,
              availableAt: now,
            },
          });

          await tx.scheduledJobRun.update({
            where: { id: run.id },
            data: {
              status: 'SUCCEEDED',
              targetQueueJobId: job.id,
              finishedAt: new Date(),
              durationMs: Math.max(1, Date.now() - now.getTime()),
            },
          });

          await tx.scheduledJob.update({
            where: { id: sched.id },
            data: {
              lastRunAt: now,
              lastStatus: 'SUCCEEDED',
              nextRunAt,
            },
          });
        });
        dispatched += 1;
      } catch (err) {
        // P2002 = duplicate occurrenceKey already handled by another worker
        const code = (err as { code?: string })?.code;
        if (code !== 'P2002') {
          console.error(`[scheduler] Failed dispatching schedule ${sched.id}:`, err);
        }
      }
    }
    return dispatched;
  }
}
