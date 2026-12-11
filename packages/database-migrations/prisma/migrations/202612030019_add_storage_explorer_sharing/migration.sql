ALTER TABLE "storage_object"
  ADD COLUMN IF NOT EXISTS "customMetadata" JSONB;

CREATE TABLE IF NOT EXISTS "storage_share_link" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "bucketId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "label" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "downloadCount" INTEGER NOT NULL DEFAULT 0,
  "lastAccessedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storage_share_link_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storage_share_link_workspaceId_bucketId_fkey"
    FOREIGN KEY ("workspaceId", "bucketId") REFERENCES "storage_bucket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "storage_share_link_tokenHash_key"
  ON "storage_share_link"("tokenHash");

CREATE INDEX IF NOT EXISTS "storage_share_link_workspaceId_bucketId_createdAt_idx"
  ON "storage_share_link"("workspaceId", "bucketId", "createdAt");

CREATE INDEX IF NOT EXISTS "storage_share_link_workspaceId_bucketId_objectKey_idx"
  ON "storage_share_link"("workspaceId", "bucketId", "objectKey");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "storage_share_link" TO cloud_app;
