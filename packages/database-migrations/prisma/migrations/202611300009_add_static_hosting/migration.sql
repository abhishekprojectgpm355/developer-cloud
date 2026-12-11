-- CreateEnum
CREATE TYPE "SiteDomainStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'FAILED');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('UPLOADING', 'VALIDATING', 'DEPLOYING', 'READY', 'FAILED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "static_site" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "subdomainLabel" TEXT NOT NULL,
    "defaultHostname" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'STATIC_HOSTING',
    "spaMode" BOOLEAN NOT NULL DEFAULT true,
    "activeDeploymentId" TEXT,
    "retainedBytes" BIGINT NOT NULL DEFAULT 0,
    "maxRetainedDeployments" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "static_site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_domain" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "status" "SiteDomainStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verificationTxtName" TEXT,
    "verificationTxtValue" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_deployment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'UPLOADING',
    "compressedBytes" BIGINT NOT NULL DEFAULT 0,
    "extractedBytes" BIGINT NOT NULL DEFAULT 0,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "artifactSha256" TEXT,
    "publishedPath" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdByUserId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_deployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_artifact" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "deploymentId" TEXT NOT NULL,
    "archivePath" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "compressedBytes" BIGINT NOT NULL,
    "extractedBytes" BIGINT NOT NULL,
    "fileCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deployment_artifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_upload_reservation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "reservedBytes" BIGINT NOT NULL,
    "actualBytes" BIGINT,
    "status" "UploadReservationStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deployment_upload_reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "static_site_resourceId_key" ON "static_site"("resourceId");
CREATE UNIQUE INDEX "static_site_defaultHostname_key" ON "static_site"("defaultHostname");
CREATE UNIQUE INDEX "static_site_workspaceId_resourceId_key" ON "static_site"("workspaceId", "resourceId");
CREATE UNIQUE INDEX "static_site_workspaceId_id_key" ON "static_site"("workspaceId", "id");
CREATE INDEX "static_site_workspaceId_idx" ON "static_site"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "site_domain_hostname_key" ON "site_domain"("hostname");
CREATE INDEX "site_domain_workspaceId_siteId_idx" ON "site_domain"("workspaceId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "site_deployment_siteId_versionNumber_key" ON "site_deployment"("siteId", "versionNumber");
CREATE UNIQUE INDEX "site_deployment_workspaceId_id_key" ON "site_deployment"("workspaceId", "id");
CREATE INDEX "site_deployment_workspaceId_siteId_createdAt_idx" ON "site_deployment"("workspaceId", "siteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "deployment_artifact_deploymentId_key" ON "deployment_artifact"("deploymentId");
CREATE UNIQUE INDEX "deployment_artifact_workspaceId_deploymentId_key" ON "deployment_artifact"("workspaceId", "deploymentId");

-- CreateIndex
CREATE INDEX "deployment_upload_reservation_workspaceId_siteId_status_idx" ON "deployment_upload_reservation"("workspaceId", "siteId", "status");

-- AddForeignKey
ALTER TABLE "static_site" ADD CONSTRAINT "static_site_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "static_site" ADD CONSTRAINT "static_site_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_domain" ADD CONSTRAINT "site_domain_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "site_domain" ADD CONSTRAINT "site_domain_workspaceId_siteId_fkey" FOREIGN KEY ("workspaceId", "siteId") REFERENCES "static_site"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_deployment" ADD CONSTRAINT "site_deployment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "site_deployment" ADD CONSTRAINT "site_deployment_workspaceId_siteId_fkey" FOREIGN KEY ("workspaceId", "siteId") REFERENCES "static_site"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_artifact" ADD CONSTRAINT "deployment_artifact_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deployment_artifact" ADD CONSTRAINT "deployment_artifact_workspaceId_deploymentId_fkey" FOREIGN KEY ("workspaceId", "deploymentId") REFERENCES "site_deployment"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_upload_reservation" ADD CONSTRAINT "deployment_upload_reservation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deployment_upload_reservation" ADD CONSTRAINT "deployment_upload_reservation_workspaceId_siteId_fkey" FOREIGN KEY ("workspaceId", "siteId") REFERENCES "static_site"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Least-privilege grants for cloud_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "static_site" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "site_domain" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "site_deployment" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "deployment_artifact" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "deployment_upload_reservation" TO cloud_app;
