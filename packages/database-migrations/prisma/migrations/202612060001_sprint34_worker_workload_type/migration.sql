ALTER TABLE "cloud"."container_application"
  ADD COLUMN IF NOT EXISTS "workloadType" TEXT NOT NULL DEFAULT 'WEB_SERVICE';
