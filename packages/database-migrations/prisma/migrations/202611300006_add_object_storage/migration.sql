-- CreateEnum
CREATE TYPE "UploadReservationStatus" AS ENUM ('PENDING', 'COMMITTED', 'ABORTED', 'UNCERTAIN');

-- CreateTable
CREATE TABLE "storage_bucket" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "physicalBucket" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'SEAWEEDFS',
    "allocatedBytes" BIGINT NOT NULL,
    "usedBytes" BIGINT NOT NULL DEFAULT 0,
    "reservedBytes" BIGINT NOT NULL DEFAULT 0,
    "objectCount" INTEGER NOT NULL DEFAULT 0,
    "accessMode" TEXT NOT NULL DEFAULT 'PRIVATE',
    "lastReconciledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_bucket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_object" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bucketId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "contentType" TEXT NOT NULL,
    "etag" TEXT,
    "sha256" TEXT,
    "isFolderMarker" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_object_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_upload_reservation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bucketId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "reservedBytes" BIGINT NOT NULL,
    "actualBytes" BIGINT,
    "status" "UploadReservationStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_upload_reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "storage_bucket_resourceId_key" ON "storage_bucket"("resourceId");
CREATE UNIQUE INDEX "storage_bucket_physicalBucket_key" ON "storage_bucket"("physicalBucket");
CREATE UNIQUE INDEX "storage_bucket_workspaceId_resourceId_key" ON "storage_bucket"("workspaceId", "resourceId");
CREATE UNIQUE INDEX "storage_bucket_workspaceId_id_key" ON "storage_bucket"("workspaceId", "id");
CREATE INDEX "storage_bucket_workspaceId_idx" ON "storage_bucket"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "storage_object_bucketId_objectKey_key" ON "storage_object"("bucketId", "objectKey");
CREATE INDEX "storage_object_workspaceId_bucketId_objectKey_idx" ON "storage_object"("workspaceId", "bucketId", "objectKey");

-- CreateIndex
CREATE INDEX "storage_upload_reservation_workspaceId_bucketId_status_idx" ON "storage_upload_reservation"("workspaceId", "bucketId", "status");
CREATE INDEX "storage_upload_reservation_status_expiresAt_idx" ON "storage_upload_reservation"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "storage_bucket" ADD CONSTRAINT "storage_bucket_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "storage_bucket" ADD CONSTRAINT "storage_bucket_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_object" ADD CONSTRAINT "storage_object_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "storage_object" ADD CONSTRAINT "storage_object_workspaceId_bucketId_fkey" FOREIGN KEY ("workspaceId", "bucketId") REFERENCES "storage_bucket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_upload_reservation" ADD CONSTRAINT "storage_upload_reservation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "storage_upload_reservation" ADD CONSTRAINT "storage_upload_reservation_workspaceId_bucketId_fkey" FOREIGN KEY ("workspaceId", "bucketId") REFERENCES "storage_bucket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Least-privilege grants for cloud_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "storage_bucket" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "storage_object" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "storage_upload_reservation" TO cloud_app;
