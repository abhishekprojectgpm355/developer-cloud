-- Sprint 31: Advanced Application Hosting and Runtime Management

ALTER TYPE "ContainerDeploymentStatus" ADD VALUE IF NOT EXISTS 'BUILDING';
ALTER TYPE "ContainerDeploymentStatus" ADD VALUE IF NOT EXISTS 'DEPLOYING';

CREATE TYPE "ContainerVolumeStatus" AS ENUM ('AVAILABLE', 'ATTACHED', 'DELETING', 'DELETED');

ALTER TABLE "container_application"
  ADD COLUMN "startupTimeoutSeconds" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "configVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "container_deployment"
  ADD COLUMN "volumeSnapshotJson" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "configVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "buildId" TEXT;

ALTER TABLE "container_environment_variable"
  ADD COLUMN "isRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "secretId" TEXT;

ALTER TABLE "container_domain"
  ADD COLUMN "isCustom" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "verificationToken" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3);

ALTER TABLE "container_build"
  ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'TRUSTED_FIXTURE',
  ADD COLUMN "dockerfilePath" TEXT;

CREATE TABLE "container_volume" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT,
  "name" TEXT NOT NULL,
  "dockerVolumeName" TEXT NOT NULL,
  "mountPath" TEXT NOT NULL DEFAULT '/data',
  "sizeMb" INTEGER NOT NULL DEFAULT 128,
  "usageBytes" BIGINT NOT NULL DEFAULT 0,
  "status" "ContainerVolumeStatus" NOT NULL DEFAULT 'AVAILABLE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "container_volume_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "container_volume_dockerVolumeName_key" ON "container_volume"("dockerVolumeName");
CREATE UNIQUE INDEX "container_volume_workspaceId_name_key" ON "container_volume"("workspaceId", "name");
CREATE UNIQUE INDEX "container_volume_workspaceId_id_key" ON "container_volume"("workspaceId", "id");
CREATE INDEX "container_volume_workspaceId_applicationId_idx" ON "container_volume"("workspaceId", "applicationId");

ALTER TABLE "container_volume"
  ADD CONSTRAINT "container_volume_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "container_volume"
  ADD CONSTRAINT "container_volume_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE SET NULL ON UPDATE CASCADE;
