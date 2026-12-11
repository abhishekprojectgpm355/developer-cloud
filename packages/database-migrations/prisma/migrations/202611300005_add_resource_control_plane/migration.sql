-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('OBJECT_STORAGE', 'POSTGRESQL', 'APP_AUTH', 'STATIC_SITE', 'CONTAINER_APP');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('PROVISIONING', 'READY', 'FAILED', 'DELETING', 'DELETED', 'DELETION_FAILED');

-- CreateEnum
CREATE TYPE "OperationType" AS ENUM ('PROVISION', 'DEPROVISION', 'RETRY_PROVISION', 'RETRY_DEPROVISION', 'RECONCILE');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'DISPATCHED', 'FAILED');

-- CreateEnum
CREATE TYPE "QuotaTier" AS ENUM ('FREE');

-- AlterTable: add composite unique key on environment for composite tenant FK
CREATE UNIQUE INDEX "environment_workspaceId_projectId_id_key" ON "environment"("workspaceId", "projectId", "id");

-- CreateTable
CREATE TABLE "resource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "ResourceType" NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MOCK',
    "isSimulation" BOOLEAN NOT NULL DEFAULT true,
    "status" "ResourceStatus" NOT NULL DEFAULT 'PROVISIONING',
    "spec" JSONB NOT NULL,
    "metadata" JSONB,
    "providerRef" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "resource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_operation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "type" "OperationType" NOT NULL,
    "status" "OperationStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "idempotencyKey" TEXT,
    "payload" JSONB,
    "result" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "requestedByUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resource_operation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_entitlement" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "tier" "QuotaTier" NOT NULL DEFAULT 'FREE',
    "simulationOnly" BOOLEAN NOT NULL DEFAULT true,
    "maxTotalResources" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_entitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_quota" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "maxCount" INTEGER NOT NULL,
    "maxStorageMb" INTEGER NOT NULL DEFAULT 0,
    "maxMemoryMb" INTEGER NOT NULL DEFAULT 0,
    "maxCpuMillicores" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_quota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_allocation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "storageMb" INTEGER NOT NULL DEFAULT 0,
    "memoryMb" INTEGER NOT NULL DEFAULT 0,
    "cpuMillicores" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "resource_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_event" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT,
    "resourceType" "ResourceType" NOT NULL,
    "eventType" TEXT NOT NULL,
    "countDelta" INTEGER NOT NULL DEFAULT 0,
    "storageMbDelta" INTEGER NOT NULL DEFAULT 0,
    "memoryMbDelta" INTEGER NOT NULL DEFAULT 0,
    "cpuMillicoresDelta" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_record" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseBody" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "resource_workspaceId_id_key" ON "resource"("workspaceId", "id");
CREATE INDEX "resource_workspaceId_status_idx" ON "resource"("workspaceId", "status");
CREATE INDEX "resource_workspaceId_projectId_environmentId_status_idx" ON "resource"("workspaceId", "projectId", "environmentId", "status");
CREATE UNIQUE INDEX "resource_env_slug_active_unique" ON "resource"("environmentId", "slug") WHERE "status" <> 'DELETED';

-- CreateIndex
CREATE UNIQUE INDEX "resource_operation_workspaceId_id_key" ON "resource_operation"("workspaceId", "id");
CREATE INDEX "resource_operation_workspaceId_resourceId_createdAt_idx" ON "resource_operation"("workspaceId", "resourceId", "createdAt");
CREATE INDEX "resource_operation_status_updatedAt_idx" ON "resource_operation"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_entitlement_workspaceId_key" ON "workspace_entitlement"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_quota_workspaceId_resourceType_key" ON "workspace_quota"("workspaceId", "resourceType");

-- CreateIndex
CREATE UNIQUE INDEX "resource_allocation_resourceId_key" ON "resource_allocation"("resourceId");
CREATE UNIQUE INDEX "resource_allocation_workspaceId_resourceId_key" ON "resource_allocation"("workspaceId", "resourceId");
CREATE INDEX "resource_allocation_workspaceId_resourceType_active_idx" ON "resource_allocation"("workspaceId", "resourceType", "active");

-- CreateIndex
CREATE INDEX "usage_event_workspaceId_createdAt_idx" ON "usage_event"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "outbox_event_status_availableAt_idx" ON "outbox_event"("status", "availableAt");
CREATE INDEX "outbox_event_workspaceId_createdAt_idx" ON "outbox_event"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_record_workspaceId_scope_key_key" ON "idempotency_record"("workspaceId", "scope", "key");
CREATE INDEX "idempotency_record_expiresAt_idx" ON "idempotency_record"("expiresAt");

-- AddForeignKey
ALTER TABLE "resource" ADD CONSTRAINT "resource_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "resource" ADD CONSTRAINT "resource_workspaceId_projectId_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_operation" ADD CONSTRAINT "resource_operation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "resource_operation" ADD CONSTRAINT "resource_operation_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_entitlement" ADD CONSTRAINT "workspace_entitlement_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_quota" ADD CONSTRAINT "workspace_quota_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_allocation" ADD CONSTRAINT "resource_allocation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "resource_allocation" ADD CONSTRAINT "resource_allocation_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbox_event" ADD CONSTRAINT "outbox_event_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_record" ADD CONSTRAINT "idempotency_record_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Least-privilege grants for cloud_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "resource" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "resource_operation" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspace_entitlement" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspace_quota" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "resource_allocation" TO cloud_app;
GRANT SELECT, INSERT ON TABLE "usage_event" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "outbox_event" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "idempotency_record" TO cloud_app;
