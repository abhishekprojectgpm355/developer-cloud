-- Sprint 10D: Complete Cloud Service Capabilities & Container Build Pipeline

CREATE TYPE "BuildStatus" AS ENUM ('QUEUED', 'PREPARING', 'BUILDING', 'PUSHING', 'SUCCEEDED', 'FAILED', 'CANCELED');

ALTER TABLE "database_instance"
  ADD COLUMN "backupScheduleCron" TEXT,
  ADD COLUMN "backupRetentionDays" INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN "lastBackupAt" TIMESTAMP(3),
  ADD COLUMN "statementTimeoutMs" INTEGER NOT NULL DEFAULT 30000,
  ADD COLUMN "idleInTxTimeoutMs" INTEGER NOT NULL DEFAULT 60000;

ALTER TABLE "site_domain"
  ADD COLUMN "verificationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "lastVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "redirectTargetUrl" TEXT;

CREATE TABLE "storage_multipart_upload" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "bucketId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "contentType" TEXT NOT NULL DEFAULT 'application/octet-stream',
  "totalSizeBytes" BIGINT,
  "uploadedBytes" BIGINT NOT NULL DEFAULT 0,
  "partCount" INTEGER NOT NULL DEFAULT 0,
  "partsJson" JSONB NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "storage_multipart_upload_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storage_multipart_upload_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "storage_multipart_upload_workspaceId_bucketId_fkey" FOREIGN KEY ("workspaceId", "bucketId") REFERENCES "storage_bucket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "storage_multipart_upload_workspaceId_bucketId_status_idx" ON "storage_multipart_upload"("workspaceId", "bucketId", "status");
CREATE INDEX "storage_multipart_upload_status_expiresAt_idx" ON "storage_multipart_upload"("status", "expiresAt");

CREATE TABLE "container_image_repo" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "environmentId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "repositoryPath" TEXT NOT NULL,
  "totalBytes" BIGINT NOT NULL DEFAULT 0,
  "retentionCount" INTEGER NOT NULL DEFAULT 5,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "container_image_repo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "container_image_repo_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "container_image_repo_repositoryPath_key" ON "container_image_repo"("repositoryPath");
CREATE UNIQUE INDEX "container_image_repo_workspaceId_id_key" ON "container_image_repo"("workspaceId", "id");
CREATE UNIQUE INDEX "container_image_repo_workspaceId_name_key" ON "container_image_repo"("workspaceId", "name");
CREATE INDEX "container_image_repo_workspaceId_idx" ON "container_image_repo"("workspaceId");

CREATE TABLE "container_image_artifact" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "repoId" TEXT NOT NULL,
  "buildId" TEXT,
  "tag" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL DEFAULT 0,
  "isPinnedByDeployment" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "container_image_artifact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "container_image_artifact_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "container_image_artifact_workspaceId_repoId_fkey" FOREIGN KEY ("workspaceId", "repoId") REFERENCES "container_image_repo"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "container_image_artifact_repoId_digest_key" ON "container_image_artifact"("repoId", "digest");
CREATE UNIQUE INDEX "container_image_artifact_workspaceId_id_key" ON "container_image_artifact"("workspaceId", "id");
CREATE INDEX "container_image_artifact_workspaceId_repoId_idx" ON "container_image_artifact"("workspaceId", "repoId");

CREATE TABLE "container_build" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "environmentId" TEXT NOT NULL,
  "repoId" TEXT NOT NULL,
  "applicationId" TEXT,
  "fixtureKey" TEXT NOT NULL,
  "sourceArchivePath" TEXT,
  "sourceSha256" TEXT,
  "sourceBytes" BIGINT NOT NULL DEFAULT 0,
  "status" "BuildStatus" NOT NULL DEFAULT 'QUEUED',
  "imageDigest" TEXT,
  "imageTag" TEXT,
  "durationMs" INTEGER,
  "logsText" TEXT,
  "errorMessage" TEXT,
  "createdByUserId" TEXT,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "container_build_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "container_build_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "container_build_workspaceId_repoId_fkey" FOREIGN KEY ("workspaceId", "repoId") REFERENCES "container_image_repo"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "container_build_workspaceId_id_key" ON "container_build"("workspaceId", "id");
CREATE INDEX "container_build_workspaceId_createdAt_idx" ON "container_build"("workspaceId", "createdAt");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "storage_multipart_upload",
  "container_image_repo",
  "container_image_artifact",
  "container_build"
TO cloud_app;
