ALTER TABLE "auth_instance"
  ADD COLUMN IF NOT EXISTS "draftEmailTemplatesJson" JSONB,
  ADD COLUMN IF NOT EXISTS "publishedEmailTemplatesJson" JSONB,
  ADD COLUMN IF NOT EXISTS "previousEmailTemplatesJson" JSONB,
  ADD COLUMN IF NOT EXISTS "emailTemplateVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "emailTemplateUpdatedAt" TIMESTAMP(3);

DO $$ BEGIN
  CREATE TYPE "AuthIdentityProviderType" AS ENUM ('GOOGLE', 'GITHUB', 'OIDC');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "auth_identity_provider" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "authInstanceId" TEXT NOT NULL,
  "providerType" "AuthIdentityProviderType" NOT NULL,
  "alias" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "clientId" TEXT NOT NULL,
  "encryptedClientSecret" TEXT NOT NULL,
  "issuerUrl" TEXT,
  "authorizationUrl" TEXT,
  "tokenUrl" TEXT,
  "jwksUrl" TEXT,
  "userInfoUrl" TEXT,
  "scopes" TEXT NOT NULL DEFAULT 'openid email profile',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_identity_provider_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_identity_provider_authInstanceId_fkey"
    FOREIGN KEY ("authInstanceId") REFERENCES "auth_instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_identity_provider_authInstanceId_alias_key"
  ON "auth_identity_provider"("authInstanceId", "alias");

CREATE INDEX IF NOT EXISTS "auth_identity_provider_workspaceId_authInstanceId_idx"
  ON "auth_identity_provider"("workspaceId", "authInstanceId");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_identity_provider" TO cloud_app;
