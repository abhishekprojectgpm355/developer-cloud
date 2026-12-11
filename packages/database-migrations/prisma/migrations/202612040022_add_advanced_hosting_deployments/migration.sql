-- Sprint 18: Advanced Hosting and Deployment Center (Additive)

ALTER TABLE "static_site"
  ADD COLUMN IF NOT EXISTS "configJson" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "site_deployment"
  ADD COLUMN IF NOT EXISTS "previewEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "previewHostname" TEXT,
  ADD COLUMN IF NOT EXISTS "previewExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sourceMetadataJson" JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS "site_deployment_previewHostname_key"
  ON "site_deployment"("previewHostname");

ALTER TABLE "container_application"
  ADD COLUMN IF NOT EXISTS "healthIntervalSeconds" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "healthTimeoutSeconds" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "healthRetries" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "healthStartPeriodSeconds" INTEGER NOT NULL DEFAULT 10;

ALTER TABLE "container_deployment"
  ADD COLUMN IF NOT EXISTS "sourceMetadataJson" JSONB NOT NULL DEFAULT '{}'::jsonb;
