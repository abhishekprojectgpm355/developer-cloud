-- CreateTable
CREATE TABLE "platform_backup_policy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "destinationType" TEXT NOT NULL DEFAULT 'LOCAL_AUTHORIZED',
    "scheduleCron" TEXT NOT NULL DEFAULT '0 2 * * *',
    "retentionCount" INTEGER NOT NULL DEFAULT 7,
    "retentionDays" INTEGER NOT NULL DEFAULT 30,
    "encryptionEnabled" BOOLEAN NOT NULL DEFAULT true,
    "encryptionKeyId" TEXT NOT NULL DEFAULT 'local-backup-key-v1',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_backup_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_backup_execution" (
    "id" TEXT NOT NULL,
    "policyId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetRef" TEXT NOT NULL,
    "destinationType" TEXT NOT NULL DEFAULT 'LOCAL_AUTHORIZED',
    "destinationPath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "sizeBytes" BIGINT,
    "durationMs" INTEGER,
    "checksumSha256" TEXT,
    "manifestJson" JSONB NOT NULL DEFAULT '{}',
    "encrypted" BOOLEAN NOT NULL DEFAULT false,
    "encryptionKeyId" TEXT,
    "integrityStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "restoreEligible" BOOLEAN NOT NULL DEFAULT false,
    "isProtected" BOOLEAN NOT NULL DEFAULT false,
    "isDisposableFixture" BOOLEAN NOT NULL DEFAULT false,
    "failureReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_backup_execution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disaster_recovery_run" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "currentStage" INTEGER NOT NULL DEFAULT 1,
    "stagesJson" JSONB NOT NULL DEFAULT '[]',
    "rpoMeasuredSeconds" INTEGER,
    "rtoMeasuredMs" INTEGER,
    "confirmedByUserId" TEXT,
    "summary" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "disaster_recovery_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_operational_alert" (
    "id" TEXT NOT NULL,
    "dedupKey" TEXT NOT NULL,
    "alertType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'WARNING',
    "serviceName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "cooldownUntil" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_operational_alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_incident" (
    "id" TEXT NOT NULL,
    "incidentNumber" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MINOR',
    "affectedServices" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'INVESTIGATING',
    "title" TEXT NOT NULL,
    "internalSummary" TEXT NOT NULL,
    "customerSafeSummary" TEXT NOT NULL,
    "isCustomerVisible" BOOLEAN NOT NULL DEFAULT false,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_incident_update" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "internalNote" TEXT NOT NULL,
    "customerSafeNote" TEXT NOT NULL,
    "authorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_incident_update_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_maintenance_notice" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "affectedServices" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "customerSafeMessage" TEXT NOT NULL,
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3) NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_maintenance_notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_backup_policy_name_key" ON "platform_backup_policy"("name");

-- CreateIndex
CREATE UNIQUE INDEX "platform_backup_execution_idempotencyKey_key" ON "platform_backup_execution"("idempotencyKey");

-- CreateIndex
CREATE INDEX "platform_backup_execution_targetType_createdAt_idx" ON "platform_backup_execution"("targetType", "createdAt");

-- CreateIndex
CREATE INDEX "platform_backup_execution_status_createdAt_idx" ON "platform_backup_execution"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "disaster_recovery_run_idempotencyKey_key" ON "disaster_recovery_run"("idempotencyKey");

-- CreateIndex
CREATE INDEX "disaster_recovery_run_createdAt_idx" ON "disaster_recovery_run"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "platform_operational_alert_dedupKey_key" ON "platform_operational_alert"("dedupKey");

-- CreateIndex
CREATE INDEX "platform_operational_alert_status_severity_createdAt_idx" ON "platform_operational_alert"("status", "severity", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "platform_incident_incidentNumber_key" ON "platform_incident"("incidentNumber");

-- CreateIndex
CREATE INDEX "platform_incident_status_detectedAt_idx" ON "platform_incident"("status", "detectedAt");

-- CreateIndex
CREATE INDEX "platform_incident_update_incidentId_createdAt_idx" ON "platform_incident_update"("incidentId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_maintenance_notice_scheduledStart_idx" ON "platform_maintenance_notice"("scheduledStart");

-- AddForeignKey
ALTER TABLE "platform_backup_execution" ADD CONSTRAINT "platform_backup_execution_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "platform_backup_policy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_incident_update" ADD CONSTRAINT "platform_incident_update_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "platform_incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reproducible DML grants for runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cloud TO cloud_app;
