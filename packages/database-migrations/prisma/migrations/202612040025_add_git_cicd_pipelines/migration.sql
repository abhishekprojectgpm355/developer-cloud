-- CreateEnum
CREATE TYPE "PipelineRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "PipelineStageStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "repository" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'LOCAL_MANAGED_GIT',
    "defaultBranch" TEXT NOT NULL DEFAULT 'main',
    "storagePath" TEXT NOT NULL,
    "headCommitSha" TEXT,
    "headCommitMessage" TEXT,
    "templateSourceKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_repository_binding" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT 'main',
    "autoTrigger" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_repository_binding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_definition" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "runnerType" TEXT NOT NULL DEFAULT 'TRUSTED_FIXTURE_PIPELINE',
    "triggerBranch" TEXT NOT NULL DEFAULT 'main',
    "requireApproval" BOOLEAN NOT NULL DEFAULT false,
    "stagesConfigJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_run" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pipelineId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "runNumber" INTEGER NOT NULL,
    "commitSha" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "status" "PipelineRunStatus" NOT NULL DEFAULT 'QUEUED',
    "triggerSource" TEXT NOT NULL DEFAULT 'MANUAL',
    "idempotencyKey" TEXT,
    "triggeredByUserId" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "deployedSiteId" TEXT,
    "deployedVersion" INTEGER,
    "deployedUrl" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_stage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pipelineRunId" TEXT NOT NULL,
    "stageOrder" INTEGER NOT NULL,
    "stageKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "PipelineStageStatus" NOT NULL DEFAULT 'PENDING',
    "logOutput" TEXT NOT NULL DEFAULT '',
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_stage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_artifact" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pipelineRunId" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "artifactPath" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "fileCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pipeline_artifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_approval" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pipelineRunId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByUserId" TEXT,
    "decidedByUserId" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deployment_approval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "repository_workspaceId_createdAt_idx" ON "repository"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "repository_workspaceId_slug_key" ON "repository"("workspaceId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "repository_workspaceId_id_key" ON "repository"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "application_repository_binding_workspaceId_applicationId_idx" ON "application_repository_binding"("workspaceId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "application_repository_binding_applicationId_repositoryId_key" ON "application_repository_binding"("applicationId", "repositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "application_repository_binding_workspaceId_id_key" ON "application_repository_binding"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "pipeline_definition_workspaceId_applicationId_idx" ON "pipeline_definition"("workspaceId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_definition_applicationId_environmentId_name_key" ON "pipeline_definition"("applicationId", "environmentId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_definition_workspaceId_id_key" ON "pipeline_definition"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "pipeline_run_workspaceId_pipelineId_createdAt_idx" ON "pipeline_run"("workspaceId", "pipelineId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_run_pipelineId_runNumber_key" ON "pipeline_run"("pipelineId", "runNumber");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_run_workspaceId_idempotencyKey_key" ON "pipeline_run"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_run_workspaceId_id_key" ON "pipeline_run"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "pipeline_stage_workspaceId_pipelineRunId_stageOrder_idx" ON "pipeline_stage"("workspaceId", "pipelineRunId", "stageOrder");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_stage_pipelineRunId_stageKey_key" ON "pipeline_stage"("pipelineRunId", "stageKey");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_stage_workspaceId_id_key" ON "pipeline_stage"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "pipeline_artifact_workspaceId_pipelineRunId_idx" ON "pipeline_artifact"("workspaceId", "pipelineRunId");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_artifact_workspaceId_id_key" ON "pipeline_artifact"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "deployment_approval_workspaceId_pipelineRunId_idx" ON "deployment_approval"("workspaceId", "pipelineRunId");

-- CreateIndex
CREATE UNIQUE INDEX "deployment_approval_workspaceId_id_key" ON "deployment_approval"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "repository" ADD CONSTRAINT "repository_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_repository_binding" ADD CONSTRAINT "application_repository_binding_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_repository_binding" ADD CONSTRAINT "application_repository_binding_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_repository_binding" ADD CONSTRAINT "application_repository_binding_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_definition" ADD CONSTRAINT "pipeline_definition_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_definition" ADD CONSTRAINT "pipeline_definition_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_definition" ADD CONSTRAINT "pipeline_definition_workspaceId_projectId_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_workspaceId_pipelineId_fkey" FOREIGN KEY ("workspaceId", "pipelineId") REFERENCES "pipeline_definition"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_workspaceId_projectId_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_stage" ADD CONSTRAINT "pipeline_stage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_stage" ADD CONSTRAINT "pipeline_stage_workspaceId_pipelineRunId_fkey" FOREIGN KEY ("workspaceId", "pipelineRunId") REFERENCES "pipeline_run"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_artifact" ADD CONSTRAINT "pipeline_artifact_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_artifact" ADD CONSTRAINT "pipeline_artifact_workspaceId_pipelineRunId_fkey" FOREIGN KEY ("workspaceId", "pipelineRunId") REFERENCES "pipeline_run"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_approval" ADD CONSTRAINT "deployment_approval_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_approval" ADD CONSTRAINT "deployment_approval_workspaceId_pipelineRunId_fkey" FOREIGN KEY ("workspaceId", "pipelineRunId") REFERENCES "pipeline_run"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_approval" ADD CONSTRAINT "deployment_approval_workspaceId_projectId_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant cloud_app DML access
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cloud TO cloud_app;
