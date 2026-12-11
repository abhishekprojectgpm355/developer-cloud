ALTER TABLE "auth_instance"
  ADD COLUMN IF NOT EXISTS "draftAppearanceJson" JSONB,
  ADD COLUMN IF NOT EXISTS "publishedAppearanceJson" JSONB,
  ADD COLUMN IF NOT EXISTS "previousAppearanceJson" JSONB,
  ADD COLUMN IF NOT EXISTS "appearanceVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "appearanceUpdatedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "auth_branding_asset" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "authInstanceId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_branding_asset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_branding_asset_authInstanceId_fkey" FOREIGN KEY ("authInstanceId") REFERENCES "auth_instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_branding_asset_objectKey_key" ON "auth_branding_asset"("objectKey");
CREATE INDEX IF NOT EXISTS "auth_branding_asset_workspaceId_authInstanceId_idx" ON "auth_branding_asset"("workspaceId", "authInstanceId");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_branding_asset" TO cloud_app;
