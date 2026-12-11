-- CreateEnum
CREATE TYPE "ResourceHealthState" AS ENUM ('HEALTHY', 'DEGRADED', 'UNHEALTHY', 'STOPPED', 'STALE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "LogSeverity" AS ENUM ('DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL');

-- CreateEnum
CREATE TYPE "AlertConditionType" AS ENUM ('CONTAINER_UNHEALTHY', 'CONTAINER_MEMORY_HIGH', 'DATABASE_CONNECTIONS_HIGH', 'STORAGE_QUOTA_HIGH', 'QUEUE_FAILED_HIGH', 'SCHEDULE_FAILED', 'PIPELINE_FAILED', 'MONITORING_UNAVAILABLE');

-- CreateEnum
CREATE TYPE "AlertIncidentStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AlertDeliveryChannel" AS ENUM ('IN_DASHBOARD', 'EMAIL', 'WEBHOOK');

-- CreateEnum
CREATE TYPE "AlertDeliveryStatus" AS ENUM ('DELIVERED', 'FAILED', 'DISABLED');

-- CreateTable
CREATE TABLE "resource_metric_sample" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT,
    "environmentId" TEXT,
    "resourceId" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "metricKey" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "isUnavailable" BOOLEAN NOT NULL DEFAULT false,
    "windowKey" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_metric_sample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_health_sample" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT,
    "environmentId" TEXT,
    "resourceId" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "state" "ResourceHealthState" NOT NULL,
    "reason" TEXT,
    "latencyMs" INTEGER,
    "source" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_health_sample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operational_log_entry" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT,
    "environmentId" TEXT,
    "resourceId" TEXT,
    "serviceType" TEXT NOT NULL,
    "severity" "LogSeverity" NOT NULL DEFAULT 'INFO',
    "source" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "redacted" BOOLEAN NOT NULL DEFAULT false,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operational_log_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_rule" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT,
    "environmentId" TEXT,
    "resourceId" TEXT,
    "name" TEXT NOT NULL,
    "conditionType" "AlertConditionType" NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "evaluationIntervalSec" INTEGER NOT NULL DEFAULT 60,
    "sustainedSeconds" INTEGER NOT NULL DEFAULT 60,
    "cooldownSeconds" INTEGER NOT NULL DEFAULT 300,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastEvaluatedAt" TIMESTAMP(3),
    "lastTriggeredAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "alert_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_incident" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "resourceId" TEXT,
    "dedupKey" TEXT NOT NULL,
    "status" "AlertIncidentStatus" NOT NULL DEFAULT 'OPEN',
    "conditionType" "AlertConditionType" NOT NULL,
    "summary" TEXT NOT NULL,
    "observedValue" DOUBLE PRECISION,
    "thresholdValue" DOUBLE PRECISION,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "lastEvaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_delivery" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "channel" "AlertDeliveryChannel" NOT NULL,
    "status" "AlertDeliveryStatus" NOT NULL,
    "recipient" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_workspace_config" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "samplingIntervalSec" INTEGER NOT NULL DEFAULT 60,
    "retentionHours" INTEGER NOT NULL DEFAULT 24,
    "maxSamplesPerResource" INTEGER NOT NULL DEFAULT 1440,
    "maxLogBytes" INTEGER NOT NULL DEFAULT 10485760,
    "appIngestionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastCollectionAt" TIMESTAMP(3),
    "lastCollectionStatus" TEXT,
    "lastCleanupAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telemetry_workspace_config_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resource_metric_sample_workspaceId_resourceId_metricKey_col_idx" ON "resource_metric_sample"("workspaceId", "resourceId", "metricKey", "collectedAt");

-- CreateIndex
CREATE INDEX "resource_metric_sample_workspaceId_collectedAt_idx" ON "resource_metric_sample"("workspaceId", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "resource_metric_sample_workspaceId_resourceId_metricKey_win_key" ON "resource_metric_sample"("workspaceId", "resourceId", "metricKey", "windowKey");

-- CreateIndex
CREATE INDEX "resource_health_sample_workspaceId_resourceId_checkedAt_idx" ON "resource_health_sample"("workspaceId", "resourceId", "checkedAt");

-- CreateIndex
CREATE INDEX "resource_health_sample_workspaceId_state_checkedAt_idx" ON "resource_health_sample"("workspaceId", "state", "checkedAt");

-- CreateIndex
CREATE INDEX "operational_log_entry_workspaceId_occurredAt_idx" ON "operational_log_entry"("workspaceId", "occurredAt");

-- CreateIndex
CREATE INDEX "operational_log_entry_workspaceId_serviceType_severity_occu_idx" ON "operational_log_entry"("workspaceId", "serviceType", "severity", "occurredAt");

-- CreateIndex
CREATE INDEX "operational_log_entry_workspaceId_resourceId_occurredAt_idx" ON "operational_log_entry"("workspaceId", "resourceId", "occurredAt");

-- CreateIndex
CREATE INDEX "alert_rule_workspaceId_enabled_idx" ON "alert_rule"("workspaceId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "alert_rule_workspaceId_id_key" ON "alert_rule"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "alert_incident_workspaceId_status_openedAt_idx" ON "alert_incident"("workspaceId", "status", "openedAt");

-- CreateIndex
CREATE INDEX "alert_incident_workspaceId_dedupKey_status_idx" ON "alert_incident"("workspaceId", "dedupKey", "status");

-- CreateIndex
CREATE UNIQUE INDEX "alert_incident_workspaceId_id_key" ON "alert_incident"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "alert_delivery_workspaceId_incidentId_createdAt_idx" ON "alert_delivery"("workspaceId", "incidentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_workspace_config_workspaceId_key" ON "telemetry_workspace_config"("workspaceId");

-- AddForeignKey
ALTER TABLE "resource_metric_sample" ADD CONSTRAINT "resource_metric_sample_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_health_sample" ADD CONSTRAINT "resource_health_sample_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operational_log_entry" ADD CONSTRAINT "operational_log_entry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_rule" ADD CONSTRAINT "alert_rule_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_incident" ADD CONSTRAINT "alert_incident_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_incident" ADD CONSTRAINT "alert_incident_workspaceId_ruleId_fkey" FOREIGN KEY ("workspaceId", "ruleId") REFERENCES "alert_rule"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_delivery" ADD CONSTRAINT "alert_delivery_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_delivery" ADD CONSTRAINT "alert_delivery_workspaceId_incidentId_fkey" FOREIGN KEY ("workspaceId", "incidentId") REFERENCES "alert_incident"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_workspace_config" ADD CONSTRAINT "telemetry_workspace_config_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant cloud_app DML access
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cloud TO cloud_app;
