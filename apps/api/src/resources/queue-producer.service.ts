import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  RESOURCE_OPERATIONS_QUEUE,
  ResourceOperationJobPayload,
} from '@cloud/provisioning';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';

@Injectable()
export class QueueProducerService implements OnModuleDestroy {
  private connection: IORedis | null = null;
  private queue: Queue<ResourceOperationJobPayload> | null = null;

  private getQueue(): Queue<ResourceOperationJobPayload> | null {
    if (this.queue) return this.queue;
    const password = process.env.VALKEY_PASSWORD;
    if (!password) {
      return null;
    }

    this.connection = new IORedis({
      host: process.env.VALKEY_HOST ?? '127.0.0.1',
      port: Number(process.env.VALKEY_PORT ?? '6379'),
      password,
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });

    this.queue = new Queue<ResourceOperationJobPayload>(RESOURCE_OPERATIONS_QUEUE, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    });

    return this.queue;
  }

  async enqueueOperation(payload: ResourceOperationJobPayload): Promise<boolean> {
    const queue = this.getQueue();
    if (!queue) return false;

    const jobName =
      payload.operationType === 'DEPROVISION' || payload.operationType === 'RETRY_DEPROVISION'
        ? 'resource.deprovision'
        : 'resource.provision';

    await queue.add(jobName, payload, {
      jobId: `op_${payload.operationId}`,
    });
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
      this.queue = null;
    }
    if (this.connection) {
      await this.connection.quit().catch(() => undefined);
      this.connection = null;
    }
  }
}
