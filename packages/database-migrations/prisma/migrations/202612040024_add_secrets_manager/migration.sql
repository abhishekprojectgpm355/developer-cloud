-- Sprint 20: Secrets Manager & Environment Configuration (Additive)

DO $$ BEGIN
  CREATE TYPE "SecretStatus" AS ENUM ('ACTIVE', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "secret" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "environmentId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "backend" TEXT NOT NULL DEFAULT 'AES_256_GCM_ENV_KEY',
  "status" "SecretStatus" NOT NULL DEFAULT 'ACTIVE',
  "currentVersion" INTEGER NOT NULL DEFAULT 1,
  "rotationIntervalDays" INTEGER,
  "lastRotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "secret_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "secret_environmentId_name_key" ON "secret"("environmentId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "secret_workspaceId_id_key" ON "secret"("workspaceId", "id");
CREATE INDEX IF NOT EXISTS "secret_workspaceId_projectId_environmentId_idx" ON "secret"("workspaceId", "projectId", "environmentId");

ALTER TABLE "secret"
  ADD CONSTRAINT "secret_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "secret"
  ADD CONSTRAINT "secret_environmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "environmentId") REFERENCES "environment"("workspaceId", "projectId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "secret_version" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "secretId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "keyVersion" TEXT NOT NULL DEFAULT 'v1',
  "checksumSha256" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "secret_version_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "secret_version_secretId_version_key" ON "secret_version"("secretId", "version");
CREATE INDEX IF NOT EXISTS "secret_version_workspaceId_secretId_idx" ON "secret_version"("workspaceId", "secretId");

ALTER TABLE "secret_version"
  ADD CONSTRAINT "secret_version_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "secret_version"
  ADD CONSTRAINT "secret_version_secretId_fkey" FOREIGN KEY ("workspaceId", "secretId") REFERENCES "secret"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "secret_binding" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "secretId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "envVarName" TEXT NOT NULL,
  "pinnedVersion" INTEGER,
  "appliedVersion" INTEGER,
  "redeployRequired" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "secret_binding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "secret_binding_targetType_targetId_envVarName_key" ON "secret_binding"("targetType", "targetId", "envVarName");
CREATE INDEX IF NOT EXISTS "secret_binding_workspaceId_secretId_idx" ON "secret_binding"("workspaceId", "secretId");

ALTER TABLE "secret_binding"
  ADD CONSTRAINT "secret_binding_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "secret_binding"
  ADD CONSTRAINT "secret_binding_secretId_fkey" FOREIGN KEY ("workspaceId", "secretId") REFERENCES "secret"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "secret_access_log" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "secretId" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "version" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "secret_access_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "secret_access_log_workspaceId_secretId_createdAt_idx" ON "secret_access_log"("workspaceId", "secretId", "createdAt");

ALTER TABLE "secret_access_log"
  ADD CONSTRAINT "secret_access_log_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "secret_access_log"
  ADD CONSTRAINT "secret_access_log_secretId_fkey" FOREIGN KEY ("workspaceId", "secretId") REFERENCES "secret"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cloud TO cloud_app;
