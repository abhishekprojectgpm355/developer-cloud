DO $$ BEGIN
  CREATE TYPE "ApplicationStatus" AS ENUM ('DRAFT', 'PROVISIONING', 'READY', 'PARTIAL_FAILURE', 'FAILED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ApplicationBindingMode" AS ENUM ('CREATE_NEW', 'ATTACH_EXISTING');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ApplicationRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL_FAILURE', 'FAILED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ApplicationStepStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "application_template_version" (
  "id" TEXT NOT NULL,
  "templateSlug" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "capabilitiesJson" JSONB NOT NULL,
  "limitationsJson" JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "application_template_version_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_template_version_templateSlug_version_key"
  ON "application_template_version"("templateSlug", "version");

CREATE TABLE IF NOT EXISTS "application" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "environmentId" TEXT NOT NULL,
  "templateVersionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "status" "ApplicationStatus" NOT NULL DEFAULT 'DRAFT',
  "configJson" JSONB,
  "createdByUserId" TEXT,
  "idempotencyKey" TEXT,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "application_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "application_templateVersionId_fkey"
    FOREIGN KEY ("templateVersionId") REFERENCES "application_template_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_workspaceId_id_key" ON "application"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "application_workspaceId_environmentId_slug_key" ON "application"("workspaceId", "environmentId", "slug");
CREATE UNIQUE INDEX IF NOT EXISTS "application_workspaceId_idempotencyKey_key" ON "application"("workspaceId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "application_workspaceId_createdAt_idx" ON "application"("workspaceId", "createdAt");

CREATE TABLE IF NOT EXISTS "application_resource_binding" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "slotKey" TEXT NOT NULL,
  "resourceType" "ResourceType" NOT NULL,
  "bindingMode" "ApplicationBindingMode" NOT NULL,
  "resourceId" TEXT,
  "createdByApp" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "application_resource_binding_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "application_resource_binding_workspaceId_applicationId_fkey"
    FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_resource_binding_applicationId_slotKey_key"
  ON "application_resource_binding"("applicationId", "slotKey");
CREATE INDEX IF NOT EXISTS "application_resource_binding_workspaceId_applicationId_idx"
  ON "application_resource_binding"("workspaceId", "applicationId");

CREATE TABLE IF NOT EXISTS "application_provisioning_run" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "status" "ApplicationRunStatus" NOT NULL DEFAULT 'RUNNING',
  "triggeredByUserId" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "application_provisioning_run_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "application_provisioning_run_workspaceId_applicationId_fkey"
    FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "application_provisioning_run_workspaceId_applicationId_createdAt_idx"
  ON "application_provisioning_run"("workspaceId", "applicationId", "createdAt");

CREATE TABLE IF NOT EXISTS "application_provisioning_step" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "stepOrder" INTEGER NOT NULL,
  "stepKey" TEXT NOT NULL,
  "resourceType" "ResourceType",
  "bindingId" TEXT,
  "status" "ApplicationStepStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "application_provisioning_step_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "application_provisioning_step_runId_fkey"
    FOREIGN KEY ("runId") REFERENCES "application_provisioning_run"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "application_provisioning_step_runId_stepKey_key"
  ON "application_provisioning_step"("runId", "stepKey");
CREATE INDEX IF NOT EXISTS "application_provisioning_step_runId_stepOrder_idx"
  ON "application_provisioning_step"("runId", "stepOrder");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "application_template_version" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "application" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "application_resource_binding" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "application_provisioning_run" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "application_provisioning_step" TO cloud_app;
