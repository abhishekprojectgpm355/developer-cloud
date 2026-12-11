-- Sprint 33: Cloud Services Completion, Domain Lifecycle, and Application Service Connectivity

ALTER TABLE "container_domain"
  ADD COLUMN "verificationMethod" TEXT NOT NULL DEFAULT 'LOCAL_FIXTURE',
  ADD COLUMN "certificateStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "certificateIssuer" TEXT,
  ADD COLUMN "certificateExpiresAt" TIMESTAMP(3);

CREATE TABLE "container_service_binding" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "envVarPrefix" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "container_service_binding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "container_service_binding_applicationId_resourceId_key"
  ON "container_service_binding"("applicationId", "resourceId");
CREATE INDEX "container_service_binding_workspaceId_applicationId_idx"
  ON "container_service_binding"("workspaceId", "applicationId");

ALTER TABLE "container_service_binding"
  ADD CONSTRAINT "container_service_binding_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "container_service_binding"
  ADD CONSTRAINT "container_service_binding_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "container_application"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cloud"."container_service_binding" TO "cloud_app";
