-- CreateEnum
CREATE TYPE "AuthClientType" AS ENUM ('PUBLIC_PKCE', 'CONFIDENTIAL');

-- CreateTable
CREATE TABLE "auth_instance" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "realmName" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'KEYCLOAK',
    "displayName" TEXT NOT NULL,
    "issuerUrl" TEXT NOT NULL,
    "discoveryUrl" TEXT NOT NULL,
    "jwksUrl" TEXT NOT NULL,
    "registrationAllowed" BOOLEAN NOT NULL DEFAULT false,
    "passwordMinLength" INTEGER NOT NULL DEFAULT 12,
    "accessTokenLifespanSec" INTEGER NOT NULL DEFAULT 300,
    "ssoSessionIdleSec" INTEGER NOT NULL DEFAULT 1800,
    "ssoSessionMaxSec" INTEGER NOT NULL DEFAULT 36000,
    "maxUsers" INTEGER NOT NULL DEFAULT 100,
    "maxClients" INTEGER NOT NULL DEFAULT 3,
    "observedUserCount" INTEGER NOT NULL DEFAULT 0,
    "observedEnabledUsers" INTEGER NOT NULL DEFAULT 0,
    "observedDisabledUsers" INTEGER NOT NULL DEFAULT 0,
    "lastObservedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_instance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_client" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "authInstanceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "keycloakClientUuid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientType" "AuthClientType" NOT NULL,
    "redirectUris" JSONB NOT NULL,
    "webOrigins" JSONB NOT NULL,
    "secretVersion" INTEGER NOT NULL DEFAULT 1,
    "lastRotatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_credential_delivery" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "authClientId" TEXT NOT NULL,
    "secretVersion" INTEGER NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "retrievedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_credential_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_instance_resourceId_key" ON "auth_instance"("resourceId");
CREATE UNIQUE INDEX "auth_instance_realmName_key" ON "auth_instance"("realmName");
CREATE UNIQUE INDEX "auth_instance_workspaceId_resourceId_key" ON "auth_instance"("workspaceId", "resourceId");
CREATE UNIQUE INDEX "auth_instance_workspaceId_id_key" ON "auth_instance"("workspaceId", "id");
CREATE INDEX "auth_instance_workspaceId_idx" ON "auth_instance"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "auth_client_authInstanceId_clientId_key" ON "auth_client"("authInstanceId", "clientId");
CREATE UNIQUE INDEX "auth_client_workspaceId_id_key" ON "auth_client"("workspaceId", "id");
CREATE INDEX "auth_client_workspaceId_authInstanceId_idx" ON "auth_client"("workspaceId", "authInstanceId");

-- CreateIndex
CREATE INDEX "auth_credential_delivery_workspaceId_authClientId_secretVers_idx" ON "auth_credential_delivery"("workspaceId", "authClientId", "secretVersion");

-- AddForeignKey
ALTER TABLE "auth_instance" ADD CONSTRAINT "auth_instance_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_instance" ADD CONSTRAINT "auth_instance_workspaceId_resourceId_fkey" FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "resource"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_client" ADD CONSTRAINT "auth_client_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_client" ADD CONSTRAINT "auth_client_workspaceId_authInstanceId_fkey" FOREIGN KEY ("workspaceId", "authInstanceId") REFERENCES "auth_instance"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_credential_delivery" ADD CONSTRAINT "auth_credential_delivery_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_credential_delivery" ADD CONSTRAINT "auth_credential_delivery_workspaceId_authClientId_fkey" FOREIGN KEY ("workspaceId", "authClientId") REFERENCES "auth_client"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Least-privilege grants for cloud_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_instance" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_client" TO cloud_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_credential_delivery" TO cloud_app;
