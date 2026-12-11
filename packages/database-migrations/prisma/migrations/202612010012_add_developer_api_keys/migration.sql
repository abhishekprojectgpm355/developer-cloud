-- CreateTable
CREATE TABLE "developer_api_key" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "creatorUserId" TEXT NOT NULL,
    "projectId" TEXT,
    "environmentId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "keyPrefix" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "scopes" TEXT[] NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "lastUsedIp" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "developer_api_key_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "developer_api_key_keyId_key" ON "developer_api_key"("keyId");
CREATE UNIQUE INDEX "developer_api_key_workspaceId_id_key" ON "developer_api_key"("workspaceId", "id");
CREATE INDEX "developer_api_key_workspaceId_creatorUserId_idx" ON "developer_api_key"("workspaceId", "creatorUserId");
CREATE INDEX "developer_api_key_creatorUserId_idx" ON "developer_api_key"("creatorUserId");

-- AddForeignKey
ALTER TABLE "developer_api_key" ADD CONSTRAINT "developer_api_key_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_api_key" ADD CONSTRAINT "developer_api_key_creatorUserId_fkey" FOREIGN KEY ("creatorUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_api_key" ADD CONSTRAINT "developer_api_key_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_api_key" ADD CONSTRAINT "developer_api_key_workspaceId_projectId_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant cloud_app least-privilege DML access
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "developer_api_key" TO cloud_app;
