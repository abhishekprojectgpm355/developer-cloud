-- Sprint 19: Cache, Message Queues, and Scheduled Jobs (Additive)

ALTER TYPE "ResourceType" ADD VALUE IF NOT EXISTS 'CACHE_INSTANCE';
ALTER TYPE "ResourceType" ADD VALUE IF NOT EXISTS 'MESSAGE_QUEUE';
ALTER TYPE "ResourceType" ADD VALUE IF NOT EXISTS 'SCHEDULED_JOB';

DO $$ BEGIN
  CREATE TYPE "QueueJobStatus" AS ENUM ('WAITING', 'DELAYED', 'ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ScheduleOverlapPolicy" AS ENUM ('SKIP', 'ALLOW');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ScheduleMissedPolicy" AS ENUM ('SKIP', 'RUN_ONCE');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ScheduleRunStatus" AS ENUM ('SUCCEEDED', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "cache_instance" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "maxKeys" INTEGER NOT NULL DEFAULT 1000,
  "maxMemoryBytes" BIGINT NOT NULL DEFAULT 16777216,
  "defaultTtlSeconds" INTEGER NOT NULL DEFAULT 3600,
  "evictionPolicy" TEXT NOT NULL DEFAULT 'VOLATILE_LRU',
  "keyCount" INTEGER NOT NULL DEFAULT 0,
  "usedBytes" BIGINT NOT NULL DEFAULT 0,
  "hitCount" BIGINT NOT NULL DEFAULT 0,
  "missCount" BIGINT NOT NULL DEFAULT 0,
  "opCount" BIGINT NOT NULL DEFAULT 0,
  "expiredCount" BIGINT NOT NULL DEFAULT 0,
  "evictedCount" BIGINT NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cache_instance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cache_instance_resourceId_key" ON "cache_instance"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "cache_instance_workspaceId_resourceId_key" ON "cache_instance"("workspaceId", "resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "cache_instance_workspaceId_id_key" ON "cache_instance"("workspaceId", "id");
CREATE INDEX IF NOT EXISTS "cache_instance_workspaceId_idx" ON "cache_instance"("workspaceId");

ALTER TABLE "cache_instance"
  ADD CONSTRAINT "cache_instance_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cache_instance"
  ADD CONSTRAINT "cache_instance_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "cache_entry" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "cacheId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "valueJson" TEXT NOT NULL,
  "valueType" TEXT NOT NULL DEFAULT 'STRING',
  "sizeBytes" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "lastAccessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cache_entry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cache_entry_cacheId_key_key" ON "cache_entry"("cacheId", "key");
CREATE INDEX IF NOT EXISTS "cache_entry_cacheId_expiresAt_idx" ON "cache_entry"("cacheId", "expiresAt");
CREATE INDEX IF NOT EXISTS "cache_entry_cacheId_lastAccessedAt_idx" ON "cache_entry"("cacheId", "lastAccessedAt");

ALTER TABLE "cache_entry"
  ADD CONSTRAINT "cache_entry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cache_entry"
  ADD CONSTRAINT "cache_entry_cacheId_fkey" FOREIGN KEY ("workspaceId", "cacheId") REFERENCES "cache_instance"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "message_queue" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "isPaused" BOOLEAN NOT NULL DEFAULT false,
  "maxDepth" INTEGER NOT NULL DEFAULT 1000,
  "maxPayloadBytes" INTEGER NOT NULL DEFAULT 65536,
  "defaultMaxAttempts" INTEGER NOT NULL DEFAULT 3,
  "defaultBackoffMs" INTEGER NOT NULL DEFAULT 5000,
  "defaultLeaseSeconds" INTEGER NOT NULL DEFAULT 30,
  "retentionHours" INTEGER NOT NULL DEFAULT 24,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "message_queue_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "message_queue_resourceId_key" ON "message_queue"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "message_queue_workspaceId_resourceId_key" ON "message_queue"("workspaceId", "resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "message_queue_workspaceId_id_key" ON "message_queue"("workspaceId", "id");
CREATE INDEX IF NOT EXISTS "message_queue_workspaceId_idx" ON "message_queue"("workspaceId");

ALTER TABLE "message_queue"
  ADD CONSTRAINT "message_queue_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "message_queue"
  ADD CONSTRAINT "message_queue_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "queue_job" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "queueId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "payloadBytes" INTEGER NOT NULL,
  "status" "QueueJobStatus" NOT NULL DEFAULT 'WAITING',
  "priority" INTEGER NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "backoffMs" INTEGER NOT NULL DEFAULT 5000,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" TEXT,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "durationMs" INTEGER,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "resultJson" JSONB,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "queue_job_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "queue_job_workspaceId_id_key" ON "queue_job"("workspaceId", "id");
CREATE INDEX IF NOT EXISTS "queue_job_queueId_status_availableAt_priority_idx" ON "queue_job"("queueId", "status", "availableAt", "priority");

ALTER TABLE "queue_job"
  ADD CONSTRAINT "queue_job_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "queue_job"
  ADD CONSTRAINT "queue_job_queueId_fkey" FOREIGN KEY ("workspaceId", "queueId") REFERENCES "message_queue"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "scheduled_job" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "cronExpression" TEXT NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'UTC',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "targetType" TEXT NOT NULL DEFAULT 'MESSAGE_QUEUE',
  "targetQueueId" TEXT,
  "targetJobName" TEXT NOT NULL DEFAULT 'scheduled-task',
  "targetPayloadJson" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "overlapPolicy" "ScheduleOverlapPolicy" NOT NULL DEFAULT 'SKIP',
  "missedPolicy" "ScheduleMissedPolicy" NOT NULL DEFAULT 'SKIP',
  "maxRetries" INTEGER NOT NULL DEFAULT 3,
  "timeoutSeconds" INTEGER NOT NULL DEFAULT 30,
  "nextRunAt" TIMESTAMP(3) NOT NULL,
  "lastRunAt" TIMESTAMP(3),
  "lastStatus" "ScheduleRunStatus",
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "scheduled_job_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "scheduled_job_resourceId_key" ON "scheduled_job"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "scheduled_job_workspaceId_resourceId_key" ON "scheduled_job"("workspaceId", "resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "scheduled_job_workspaceId_id_key" ON "scheduled_job"("workspaceId", "id");
CREATE INDEX IF NOT EXISTS "scheduled_job_workspaceId_enabled_nextRunAt_idx" ON "scheduled_job"("workspaceId", "enabled", "nextRunAt");

ALTER TABLE "scheduled_job"
  ADD CONSTRAINT "scheduled_job_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "scheduled_job"
  ADD CONSTRAINT "scheduled_job_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "scheduled_job_run" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "scheduleId" TEXT NOT NULL,
  "occurrenceKey" TEXT NOT NULL,
  "status" "ScheduleRunStatus" NOT NULL,
  "targetQueueJobId" TEXT,
  "triggeredBy" TEXT NOT NULL DEFAULT 'SCHEDULER',
  "errorMessage" TEXT,
  "durationMs" INTEGER,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "scheduled_job_run_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "scheduled_job_run_scheduleId_occurrenceKey_key" ON "scheduled_job_run"("scheduleId", "occurrenceKey");
CREATE INDEX IF NOT EXISTS "scheduled_job_run_workspaceId_scheduleId_startedAt_idx" ON "scheduled_job_run"("workspaceId", "scheduleId", "startedAt");

ALTER TABLE "scheduled_job_run"
  ADD CONSTRAINT "scheduled_job_run_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "scheduled_job_run"
  ADD CONSTRAINT "scheduled_job_run_scheduleId_fkey" FOREIGN KEY ("workspaceId", "scheduleId") REFERENCES "scheduled_job"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cloud TO cloud_app;
