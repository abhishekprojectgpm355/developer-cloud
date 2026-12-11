-- CreateEnum
CREATE TYPE "PlatformAdminRole" AS ENUM ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR');

-- CreateEnum
CREATE TYPE "AccountAdminStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ServiceAvailabilityState" AS ENUM ('AVAILABLE', 'MAINTENANCE', 'DISABLED_FOR_NEW_RESOURCES');

-- CreateTable
CREATE TABLE "platform_admin_member" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "PlatformAdminRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "grantedByUserId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_admin_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_account_control" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "AccountAdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "suspensionReason" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "suspendedByUserId" TEXT,
    "restoredAt" TIMESTAMP(3),
    "restoredByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_account_control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_admin_control" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "status" "AccountAdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "suspensionReason" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "suspendedByUserId" TEXT,
    "restoredAt" TIMESTAMP(3),
    "restoredByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_admin_control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_plan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_plan_version" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "maxTotalResources" INTEGER NOT NULL,
    "quotasJson" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_plan_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_plan_assignment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "planVersionId" TEXT NOT NULL,
    "assignedByUserId" TEXT,
    "reason" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_plan_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_entitlement_override" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceType" "ResourceType",
    "maxTotalResources" INTEGER,
    "maxCount" INTEGER,
    "maxStorageMb" INTEGER,
    "maxMemoryMb" INTEGER,
    "maxCpuMillicores" INTEGER,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_entitlement_override_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_availability_config" (
    "id" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "state" "ServiceAvailabilityState" NOT NULL DEFAULT 'AVAILABLE',
    "message" TEXT,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_availability_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_capacity_config" (
    "id" TEXT NOT NULL,
    "resourceType" "ResourceType" NOT NULL,
    "maxGlobalCount" INTEGER NOT NULL,
    "maxGlobalStorageMb" INTEGER NOT NULL,
    "maxGlobalMemoryMb" INTEGER NOT NULL,
    "maxGlobalCpuMillicores" INTEGER NOT NULL,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_capacity_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admin_audit_event" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "actorRole" "PlatformAdminRole" NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "correlationId" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'SUCCEEDED',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admin_audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_admin_member_userId_key" ON "platform_admin_member"("userId");
CREATE UNIQUE INDEX "user_account_control_userId_key" ON "user_account_control"("userId");
CREATE UNIQUE INDEX "workspace_admin_control_workspaceId_key" ON "workspace_admin_control"("workspaceId");
CREATE UNIQUE INDEX "platform_plan_code_key" ON "platform_plan"("code");
CREATE UNIQUE INDEX "platform_plan_version_planId_versionNumber_key" ON "platform_plan_version"("planId", "versionNumber");
CREATE UNIQUE INDEX "workspace_plan_assignment_workspaceId_key" ON "workspace_plan_assignment"("workspaceId");
CREATE INDEX "workspace_entitlement_override_workspaceId_isActive_idx" ON "workspace_entitlement_override"("workspaceId", "isActive");
CREATE UNIQUE INDEX "service_availability_config_resourceType_key" ON "service_availability_config"("resourceType");
CREATE UNIQUE INDEX "platform_capacity_config_resourceType_key" ON "platform_capacity_config"("resourceType");
CREATE INDEX "platform_admin_audit_event_createdAt_idx" ON "platform_admin_audit_event"("createdAt");
CREATE INDEX "platform_admin_audit_event_actorUserId_createdAt_idx" ON "platform_admin_audit_event"("actorUserId", "createdAt");
CREATE INDEX "platform_admin_audit_event_targetType_targetId_idx" ON "platform_admin_audit_event"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "platform_admin_member" ADD CONSTRAINT "platform_admin_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_account_control" ADD CONSTRAINT "user_account_control_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspace_admin_control" ADD CONSTRAINT "workspace_admin_control_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_plan_version" ADD CONSTRAINT "platform_plan_version_planId_fkey" FOREIGN KEY ("planId") REFERENCES "platform_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspace_plan_assignment" ADD CONSTRAINT "workspace_plan_assignment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspace_plan_assignment" ADD CONSTRAINT "workspace_plan_assignment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "platform_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "workspace_plan_assignment" ADD CONSTRAINT "workspace_plan_assignment_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "platform_plan_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "workspace_entitlement_override" ADD CONSTRAINT "workspace_entitlement_override_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_admin_audit_event" ADD CONSTRAINT "platform_admin_audit_event_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Grant cloud_app least-privilege DML access (audit table is append-only)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_admin_member" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "user_account_control" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspace_admin_control" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_plan" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_plan_version" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspace_plan_assignment" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspace_entitlement_override" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "service_availability_config" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_capacity_config" TO cloud_app;
GRANT SELECT, INSERT ON TABLE "platform_admin_audit_event" TO cloud_app;

-- Seed default FREE plan v1, DEVELOPER_PLUS plan v1, service availability, and conservative global capacity
INSERT INTO "platform_plan" ("id", "code", "name", "description", "isActive", "updatedAt")
VALUES
  ('plan_free', 'FREE', 'Free Local Development Plan', 'Provisional local development limits across all five services.', true, CURRENT_TIMESTAMP),
  ('plan_dev_plus', 'DEVELOPER_PLUS', 'Developer Plus (Local)', 'Expanded local quota tier subject to global infrastructure capacity.', true, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "platform_plan_version" ("id", "planId", "versionNumber", "maxTotalResources", "quotasJson", "isDefault")
VALUES
  (
    'planv_free_v1',
    'plan_free',
    1,
    10,
    '{"OBJECT_STORAGE":{"maxCount":3,"maxStorageMb":1024,"maxMemoryMb":0,"maxCpuMillicores":0},"POSTGRESQL":{"maxCount":2,"maxStorageMb":512,"maxMemoryMb":256,"maxCpuMillicores":500},"APP_AUTH":{"maxCount":1,"maxStorageMb":0,"maxMemoryMb":256,"maxCpuMillicores":250},"STATIC_SITE":{"maxCount":3,"maxStorageMb":450,"maxMemoryMb":0,"maxCpuMillicores":0},"CONTAINER_APP":{"maxCount":1,"maxStorageMb":0,"maxMemoryMb":256,"maxCpuMillicores":250}}'::jsonb,
    true
  ),
  (
    'planv_dev_plus_v1',
    'plan_dev_plus',
    1,
    20,
    '{"OBJECT_STORAGE":{"maxCount":6,"maxStorageMb":2048,"maxMemoryMb":0,"maxCpuMillicores":0},"POSTGRESQL":{"maxCount":4,"maxStorageMb":1024,"maxMemoryMb":512,"maxCpuMillicores":1000},"APP_AUTH":{"maxCount":2,"maxStorageMb":0,"maxMemoryMb":512,"maxCpuMillicores":500},"STATIC_SITE":{"maxCount":6,"maxStorageMb":900,"maxMemoryMb":0,"maxCpuMillicores":0},"CONTAINER_APP":{"maxCount":2,"maxStorageMb":0,"maxMemoryMb":512,"maxCpuMillicores":500}}'::jsonb,
    false
  )
ON CONFLICT ("planId", "versionNumber") DO NOTHING;

INSERT INTO "service_availability_config" ("id", "resourceType", "state", "message", "updatedAt")
VALUES
  ('svc_avail_obj', 'OBJECT_STORAGE', 'AVAILABLE', NULL, CURRENT_TIMESTAMP),
  ('svc_avail_pg', 'POSTGRESQL', 'AVAILABLE', NULL, CURRENT_TIMESTAMP),
  ('svc_avail_auth', 'APP_AUTH', 'AVAILABLE', NULL, CURRENT_TIMESTAMP),
  ('svc_avail_static', 'STATIC_SITE', 'AVAILABLE', NULL, CURRENT_TIMESTAMP),
  ('svc_avail_cnt', 'CONTAINER_APP', 'AVAILABLE', NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("resourceType") DO NOTHING;

INSERT INTO "platform_capacity_config" ("id", "resourceType", "maxGlobalCount", "maxGlobalStorageMb", "maxGlobalMemoryMb", "maxGlobalCpuMillicores", "updatedAt")
VALUES
  ('cap_obj', 'OBJECT_STORAGE', 12, 4096, 0, 0, CURRENT_TIMESTAMP),
  ('cap_pg', 'POSTGRESQL', 6, 2048, 512, 1000, CURRENT_TIMESTAMP),
  ('cap_auth', 'APP_AUTH', 3, 0, 512, 500, CURRENT_TIMESTAMP),
  ('cap_static', 'STATIC_SITE', 12, 2048, 0, 0, CURRENT_TIMESTAMP),
  ('cap_cnt', 'CONTAINER_APP', 2, 0, 512, 500, CURRENT_TIMESTAMP)
ON CONFLICT ("resourceType") DO NOTHING;
