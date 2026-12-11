-- AlterEnum
ALTER TYPE "OperationType" ADD VALUE 'ROTATE_CREDENTIALS';
ALTER TYPE "OperationType" ADD VALUE 'BACKUP_CREATE';
ALTER TYPE "OperationType" ADD VALUE 'RESTORE_DATABASE';

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('PENDING', 'READY', 'FAILED', 'DELETED');

-- CreateTable
CREATE TABLE "database_instance" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "physicalDatabase" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL,
    "loginRole" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'POSTGRESQL',
    "host" TEXT NOT NULL DEFAULT '127.0.0.1',
    "port" INTEGER NOT NULL DEFAULT 5433,
    "allocatedBytes" BIGINT NOT NULL,
    "observedSizeBytes" BIGINT NOT NULL DEFAULT 0,
    "lastMeasuredAt" TIMESTAMP(3),
    "connectionLimit" INTEGER NOT NULL DEFAULT 5,
    "activeConnections" INTEGER NOT NULL DEFAULT 0,
    "sslMode" TEXT NOT NULL DEFAULT 'disable',
    "credentialVersion" INTEGER NOT NULL DEFAULT 1,
    "lastRotatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "database_instance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_credential_delivery" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "databaseId" TEXT NOT NULL,
    "credentialVersion" INTEGER NOT NULL,
    "encryptedPassword" TEXT NOT NULL,
    "retrievedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "database_credential_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_backup" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "databaseId" TEXT,
    "sourceResourceId" TEXT NOT NULL,
    "sourcePhysicalDb" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL DEFAULT 0,
    "sha256" TEXT,
    "status" "BackupStatus" NOT NULL DEFAULT 'PENDING',
    "retentionDays" INTEGER NOT NULL DEFAULT 7,
    "errorMessage" TEXT,
    "requestedByUserId" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "database_backup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "database_instance_resourceId_key" ON "database_instance"("resourceId");
CREATE UNIQUE INDEX "database_instance_physicalDatabase_key" ON "database_instance"("physicalDatabase");
CREATE UNIQUE INDEX "database_instance_ownerRole_key" ON "database_instance"("ownerRole");
CREATE UNIQUE INDEX "database_instance_loginRole_key" ON "database_instance"("loginRole");
CREATE UNIQUE INDEX "database_instance_workspaceId_resourceId_key" ON "database_instance"("workspaceId", "resourceId");
CREATE UNIQUE INDEX "database_instance_workspaceId_id_key" ON "database_instance"("workspaceId", "id");
CREATE INDEX "database_instance_workspaceId_idx" ON "database_instance"("workspaceId");

-- CreateIndex
CREATE INDEX "database_credential_delivery_workspaceId_databaseId_credentia_idx" ON "database_credential_delivery"("workspaceId", "databaseId", "credentialVersion");

-- CreateIndex
CREATE INDEX "database_backup_workspaceId_databaseId_createdAt_idx" ON "database_backup"("workspaceId", "databaseId", "createdAt");
CREATE INDEX "database_backup_workspaceId_sourceResourceId_createdAt_idx" ON "database_backup"("workspaceId", "sourceResourceId", "createdAt");

-- AddForeignKey
ALTER TABLE "database_instance" ADD CONSTRAINT "database_instance_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "database_instance" ADD CONSTRAINT "database_instance_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_credential_delivery" ADD CONSTRAINT "database_credential_delivery_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "database_credential_delivery" ADD CONSTRAINT "database_credential_delivery_workspaceId_databaseId_fkey" FOREIGN KEY ("workspaceId", "databaseId") REFERENCES "database_instance"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_backup" ADD CONSTRAINT "database_backup_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "database_backup" ADD CONSTRAINT "database_backup_workspaceId_databaseId_fkey" FOREIGN KEY ("workspaceId", "databaseId") REFERENCES "database_instance"("workspaceId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Least-privilege grants for cloud_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "database_instance" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "database_credential_delivery" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "database_backup" TO cloud_app;
