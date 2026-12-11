-- Sprint 32: Advanced Deployment Platform, Git Integration and Automatic Recovery

ALTER TABLE "site_deployment"
  ADD COLUMN "manifestSha256" TEXT,
  ADD COLUMN "fileManifestJson" JSONB;

ALTER TABLE "container_application"
  ADD COLUMN "repositoryId" TEXT,
  ADD COLUMN "gitBranch" TEXT,
  ADD COLUMN "gitSourceDir" TEXT NOT NULL DEFAULT '.',
  ADD COLUMN "gitDockerfilePath" TEXT NOT NULL DEFAULT 'Dockerfile',
  ADD COLUMN "autoDeployEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trustedSourceApproved" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trustedApprovedByUserId" TEXT,
  ADD COLUMN "trustedApprovedCommitSha" TEXT,
  ADD COLUMN "webhookSecretCiphertext" TEXT,
  ADD COLUMN "consecutiveRecoveryFailures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastRecoveryAttemptAt" TIMESTAMP(3);

ALTER TABLE "container_deployment"
  ADD COLUMN "gitCommitSha" TEXT,
  ADD COLUMN "gitBranch" TEXT,
  ADD COLUMN "gitCommitMessage" TEXT,
  ADD COLUMN "rollbackFromDeploymentId" TEXT,
  ADD COLUMN "secretRefsJson" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "container_build"
  ADD COLUMN "repositoryId" TEXT,
  ADD COLUMN "gitBranch" TEXT,
  ADD COLUMN "gitCommitSha" TEXT,
  ADD COLUMN "gitCommitMessage" TEXT,
  ADD COLUMN "gitSourceDir" TEXT,
  ADD COLUMN "triggerSource" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "webhookDeliveryId" TEXT,
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "container_webhook_delivery" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "repositoryId" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "branch" TEXT NOT NULL,
  "commitSha" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACCEPTED',
  "buildId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "container_webhook_delivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "container_webhook_delivery_applicationId_deliveryId_key"
  ON "container_webhook_delivery"("applicationId", "deliveryId");
CREATE INDEX "container_webhook_delivery_workspaceId_applicationId_createdAt_idx"
  ON "container_webhook_delivery"("workspaceId", "applicationId", "createdAt");

ALTER TABLE "container_webhook_delivery"
  ADD CONSTRAINT "container_webhook_delivery_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "container_webhook_delivery"
  ADD CONSTRAINT "container_webhook_delivery_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "container_recovery_event" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "previousState" TEXT NOT NULL,
  "targetState" TEXT NOT NULL,
  "containerName" TEXT,
  "status" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "container_recovery_event_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "container_recovery_event_workspaceId_applicationId_createdAt_idx"
  ON "container_recovery_event"("workspaceId", "applicationId", "createdAt");

ALTER TABLE "container_recovery_event"
  ADD CONSTRAINT "container_recovery_event_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "container_recovery_event"
  ADD CONSTRAINT "container_recovery_event_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cloud"."container_volume" TO "cloud_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cloud"."container_webhook_delivery" TO "cloud_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cloud"."container_recovery_event" TO "cloud_app";
