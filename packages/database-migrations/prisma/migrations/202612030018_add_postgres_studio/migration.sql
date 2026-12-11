ALTER TABLE "database_instance"
  ADD COLUMN IF NOT EXISTS "studioRole" TEXT,
  ADD COLUMN IF NOT EXISTS "studioEncryptedPassword" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "database_instance_studioRole_key" ON "database_instance"("studioRole");

DO $$ BEGIN
  CREATE TYPE "StudioQueryMode" AS ENUM ('READ_ONLY', 'WRITE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "StudioQueryStatus" AS ENUM ('SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "database_query_history" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "databaseId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "mode" "StudioQueryMode" NOT NULL,
  "status" "StudioQueryStatus" NOT NULL,
  "durationMs" INTEGER NOT NULL,
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "database_query_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "database_query_history_workspaceId_databaseId_fkey"
    FOREIGN KEY ("workspaceId", "databaseId") REFERENCES "database_instance"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "database_query_history_workspaceId_databaseId_createdAt_idx"
  ON "database_query_history"("workspaceId", "databaseId", "createdAt");

CREATE TABLE IF NOT EXISTS "database_saved_query" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "databaseId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "sqlText" TEXT NOT NULL,
  "mode" "StudioQueryMode" NOT NULL DEFAULT 'READ_ONLY',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "database_saved_query_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "database_saved_query_workspaceId_databaseId_fkey"
    FOREIGN KEY ("workspaceId", "databaseId") REFERENCES "database_instance"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "database_saved_query_workspaceId_databaseId_updatedAt_idx"
  ON "database_saved_query"("workspaceId", "databaseId", "updatedAt");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "database_query_history" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "database_saved_query" TO cloud_app;
