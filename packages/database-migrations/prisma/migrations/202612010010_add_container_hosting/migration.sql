-- CreateEnum
CREATE TYPE "ContainerDeploymentStatus" AS ENUM ('QUEUED', 'PULLING', 'STARTING', 'HEALTH_CHECKING', 'READY', 'FAILED', 'STOPPED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ContainerRuntimeState" AS ENUM ('STOPPED', 'STARTING', 'RUNNING', 'FAILED', 'REMOVED');

-- CreateEnum
CREATE TYPE "ContainerHealthStatus" AS ENUM ('UNKNOWN', 'HEALTHY', 'UNHEALTHY');

-- CreateEnum
CREATE TYPE "ContainerDomainStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'FAILED');

-- CreateTable
CREATE TABLE "container_application" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "subdomainLabel" TEXT NOT NULL,
    "defaultHostname" TEXT NOT NULL,
    "approvedImageKey" TEXT NOT NULL,
    "imageReference" TEXT NOT NULL,
    "imageDigest" TEXT NOT NULL,
    "containerPort" INTEGER NOT NULL DEFAULT 80,
    "healthCheckPath" TEXT NOT NULL DEFAULT '/',
    "runtimeState" "ContainerRuntimeState" NOT NULL DEFAULT 'STOPPED',
    "healthStatus" "ContainerHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "activeDeploymentId" TEXT,
    "activeContainerId" TEXT,
    "activeContainerName" TEXT,
    "cpuMillicoresLimit" INTEGER NOT NULL DEFAULT 250,
    "memoryMbLimit" INTEGER NOT NULL DEFAULT 256,
    "pidsLimit" INTEGER NOT NULL DEFAULT 64,
    "tmpfsMbLimit" INTEGER NOT NULL DEFAULT 32,
    "maxRetainedDeployments" INTEGER NOT NULL DEFAULT 3,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "container_application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_deployment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "ContainerDeploymentStatus" NOT NULL DEFAULT 'QUEUED',
    "approvedImageKey" TEXT NOT NULL,
    "imageReference" TEXT NOT NULL,
    "imageDigest" TEXT NOT NULL,
    "containerPort" INTEGER NOT NULL,
    "healthCheckPath" TEXT NOT NULL DEFAULT '/',
    "containerId" TEXT,
    "containerName" TEXT,
    "envSnapshotJson" JSONB NOT NULL DEFAULT '{}',
    "configSnapshotJson" JSONB NOT NULL DEFAULT '{}',
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdByUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "container_deployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_environment_variable" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "isSecret" BOOLEAN NOT NULL DEFAULT false,
    "valuePlaintext" TEXT,
    "valueCiphertext" TEXT,
    "valueIv" TEXT,
    "valueTag" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "container_environment_variable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_runtime_observation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "deploymentId" TEXT,
    "containerId" TEXT,
    "runtimeState" "ContainerRuntimeState" NOT NULL,
    "healthStatus" "ContainerHealthStatus" NOT NULL,
    "cpuPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "memoryUsageBytes" BIGINT NOT NULL DEFAULT 0,
    "memoryLimitBytes" BIGINT NOT NULL DEFAULT 0,
    "pidsCurrent" INTEGER NOT NULL DEFAULT 0,
    "restartCount" INTEGER NOT NULL DEFAULT 0,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "container_runtime_observation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_domain" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT true,
    "status" "ContainerDomainStatus" NOT NULL DEFAULT 'INACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "container_domain_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "container_application_resourceId_key" ON "container_application"("resourceId");
CREATE UNIQUE INDEX "container_application_subdomainLabel_key" ON "container_application"("subdomainLabel");
CREATE UNIQUE INDEX "container_application_defaultHostname_key" ON "container_application"("defaultHostname");
CREATE UNIQUE INDEX "container_application_workspaceId_resourceId_key" ON "container_application"("workspaceId", "resourceId");
CREATE UNIQUE INDEX "container_application_workspaceId_id_key" ON "container_application"("workspaceId", "id");
CREATE INDEX "container_application_workspaceId_idx" ON "container_application"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "container_deployment_applicationId_versionNumber_key" ON "container_deployment"("applicationId", "versionNumber");
CREATE UNIQUE INDEX "container_deployment_workspaceId_id_key" ON "container_deployment"("workspaceId", "id");
CREATE INDEX "container_deployment_workspaceId_applicationId_createdAt_idx" ON "container_deployment"("workspaceId", "applicationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "container_environment_variable_applicationId_key_key" ON "container_environment_variable"("applicationId", "key");
CREATE UNIQUE INDEX "container_environment_variable_workspaceId_id_key" ON "container_environment_variable"("workspaceId", "id");
CREATE INDEX "container_environment_variable_workspaceId_applicationId_idx" ON "container_environment_variable"("workspaceId", "applicationId");

-- CreateIndex
CREATE INDEX "container_runtime_observation_workspaceId_applicationId_observedAt_idx" ON "container_runtime_observation"("workspaceId", "applicationId", "observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "container_domain_hostname_key" ON "container_domain"("hostname");
CREATE INDEX "container_domain_workspaceId_applicationId_idx" ON "container_domain"("workspaceId", "applicationId");

-- AddForeignKey
ALTER TABLE "container_application" ADD CONSTRAINT "container_application_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_application" ADD CONSTRAINT "container_application_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "container_deployment" ADD CONSTRAINT "container_deployment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_deployment" ADD CONSTRAINT "container_deployment_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "container_environment_variable" ADD CONSTRAINT "container_environment_variable_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_environment_variable" ADD CONSTRAINT "container_environment_variable_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "container_runtime_observation" ADD CONSTRAINT "container_runtime_observation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_runtime_observation" ADD CONSTRAINT "container_runtime_observation_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_runtime_observation" ADD CONSTRAINT "container_runtime_observation_workspaceId_deploymentId_fkey" FOREIGN KEY ("workspaceId", "deploymentId") REFERENCES "container_deployment"("workspaceId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "container_domain" ADD CONSTRAINT "container_domain_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "container_domain" ADD CONSTRAINT "container_domain_workspaceId_applicationId_fkey" FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant cloud_app least-privilege DML access
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "container_application" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "container_deployment" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "container_environment_variable" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "container_runtime_observation" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "container_domain" TO cloud_app;
