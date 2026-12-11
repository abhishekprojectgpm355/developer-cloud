-- Sprint 10C: Plans, Usage Metering, Cost Accounting and Billing Foundation

CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');
CREATE TYPE "SubscriptionStatus" AS ENUM ('FREE', 'PENDING_CHANGE', 'ACTIVE', 'CANCEL_AT_PERIOD_END', 'CANCELED', 'SUSPENDED');
CREATE TYPE "StatementStatus" AS ENUM ('DRAFT', 'FINALIZED', 'VOID');

ALTER TABLE "usage_event"
  ADD COLUMN "metricId" TEXT,
  ADD COLUMN "quantity" BIGINT,
  ADD COLUMN "unit" TEXT,
  ADD COLUMN "observationType" TEXT,
  ADD COLUMN "quality" TEXT,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "windowStart" TIMESTAMP(3),
  ADD COLUMN "windowEnd" TIMESTAMP(3),
  ADD COLUMN "dedupKey" TEXT;

CREATE UNIQUE INDEX "usage_event_dedupKey_key" ON "usage_event"("dedupKey");
CREATE INDEX "usage_event_workspaceId_metricId_createdAt_idx" ON "usage_event"("workspaceId", "metricId", "createdAt");

ALTER TABLE "platform_plan"
  ADD COLUMN "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT';

UPDATE "platform_plan" SET "status" = 'ACTIVE' WHERE "code" = 'FREE';

ALTER TABLE "platform_plan_version"
  ADD COLUMN "status" "PlanStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "isImmutable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "effectiveTo" TIMESTAMP(3);

ALTER TABLE "workspace_plan_assignment"
  ADD COLUMN "subscriptionStatus" "SubscriptionStatus" NOT NULL DEFAULT 'FREE',
  ADD COLUMN "billingCycleStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "billingCycleEnd" TIMESTAMP(3),
  ADD COLUMN "pendingPlanVersionId" TEXT,
  ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "canceledAt" TIMESTAMP(3);

CREATE TABLE "workspace_plan_history" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "planVersionId" TEXT NOT NULL,
  "subscriptionStatus" "SubscriptionStatus" NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "actorUserId" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_plan_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_plan_history_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "workspace_plan_history_workspaceId_effectiveFrom_idx" ON "workspace_plan_history"("workspaceId", "effectiveFrom");

CREATE TABLE "pricing_version" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "planVersionId" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "monthlyBaseMinor" INTEGER NOT NULL DEFAULT 0,
  "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
  "isSyntheticFixture" BOOLEAN NOT NULL DEFAULT false,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pricing_version_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pricing_version_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "platform_plan_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "pricing_version_code_key" ON "pricing_version"("code");
CREATE INDEX "pricing_version_planVersionId_status_idx" ON "pricing_version"("planVersionId", "status");

CREATE TABLE "pricing_rate" (
  "id" TEXT NOT NULL,
  "pricingVersionId" TEXT NOT NULL,
  "metricId" TEXT NOT NULL,
  "serviceType" "ResourceType",
  "unit" TEXT NOT NULL,
  "includedQuantity" BIGINT NOT NULL DEFAULT 0,
  "unitPriceMinorNum" BIGINT NOT NULL DEFAULT 0,
  "unitPriceMinorDen" BIGINT NOT NULL DEFAULT 1,
  "billingUnitStep" BIGINT NOT NULL DEFAULT 1,
  "isBillable" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pricing_rate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pricing_rate_pricingVersionId_fkey" FOREIGN KEY ("pricingVersionId") REFERENCES "pricing_version"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "pricing_rate_pricingVersionId_metricId_key" ON "pricing_rate"("pricingVersionId", "metricId");

CREATE TABLE "usage_aggregate" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "resourceId" TEXT,
  "resourceType" "ResourceType",
  "metricId" TEXT NOT NULL,
  "periodType" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "unit" TEXT NOT NULL,
  "aggregationMethod" TEXT NOT NULL,
  "observedTotal" BIGINT NOT NULL DEFAULT 0,
  "sampleCount" INTEGER NOT NULL DEFAULT 0,
  "missingCount" INTEGER NOT NULL DEFAULT 0,
  "quality" TEXT NOT NULL DEFAULT 'OBSERVED',
  "lastObservedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "usage_aggregate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "usage_aggregate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "usage_aggregate_workspaceId_resourceId_metricId_periodType_periodStart_key"
  ON "usage_aggregate"("workspaceId", "resourceId", "metricId", "periodType", "periodStart");
CREATE INDEX "usage_aggregate_workspaceId_periodType_periodStart_idx"
  ON "usage_aggregate"("workspaceId", "periodType", "periodStart");

CREATE TABLE "workspace_budget_config" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "monthlyBudgetMinor" INTEGER,
  "thresholdPercents" INTEGER[] NOT NULL DEFAULT ARRAY[80, 90, 100]::INTEGER[],
  "notifyInApp" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "workspace_budget_config_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_budget_config_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "workspace_budget_config_workspaceId_key" ON "workspace_budget_config"("workspaceId");

CREATE TABLE "workspace_usage_alert" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "metricId" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "thresholdPercent" INTEGER NOT NULL,
  "utilizationPercent" INTEGER NOT NULL,
  "message" TEXT NOT NULL,
  "acknowledgedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_usage_alert_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_usage_alert_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "workspace_usage_alert_workspaceId_metricId_periodStart_thresholdPercent_key"
  ON "workspace_usage_alert"("workspaceId", "metricId", "periodStart", "thresholdPercent");
CREATE INDEX "workspace_usage_alert_workspaceId_createdAt_idx" ON "workspace_usage_alert"("workspaceId", "createdAt");

CREATE TABLE "billing_statement" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "planVersionId" TEXT NOT NULL,
  "pricingVersionId" TEXT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "baseAmountMinor" INTEGER NOT NULL DEFAULT 0,
  "usageAmountMinor" INTEGER NOT NULL DEFAULT 0,
  "adjustmentAmountMinor" INTEGER NOT NULL DEFAULT 0,
  "totalAmountMinor" INTEGER NOT NULL DEFAULT 0,
  "status" "StatementStatus" NOT NULL DEFAULT 'DRAFT',
  "calculationSnapshot" JSONB NOT NULL DEFAULT '{}',
  "incompleteDataWarning" BOOLEAN NOT NULL DEFAULT false,
  "finalizedAt" TIMESTAMP(3),
  "finalizedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "billing_statement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_statement_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "billing_statement_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "platform_plan_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_statement_pricingVersionId_fkey" FOREIGN KEY ("pricingVersionId") REFERENCES "pricing_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "billing_statement_workspaceId_periodStart_periodEnd_status_idx"
  ON "billing_statement"("workspaceId", "periodStart", "periodEnd", "status");

CREATE TABLE "billing_line_item" (
  "id" TEXT NOT NULL,
  "statementId" TEXT NOT NULL,
  "serviceType" "ResourceType",
  "metricId" TEXT,
  "description" TEXT NOT NULL,
  "quantity" BIGINT NOT NULL,
  "includedQuantity" BIGINT NOT NULL DEFAULT 0,
  "billableQuantity" BIGINT NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL,
  "unitPriceMinorNum" BIGINT NOT NULL DEFAULT 0,
  "unitPriceMinorDen" BIGINT NOT NULL DEFAULT 1,
  "amountMinor" INTEGER NOT NULL DEFAULT 0,
  "isEstimated" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "billing_line_item_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_line_item_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "billing_statement"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "billing_line_item_statementId_idx" ON "billing_line_item"("statementId");

CREATE TABLE "billing_adjustment" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "statementId" TEXT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_adjustment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_adjustment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "billing_adjustment_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "billing_statement"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "billing_adjustment_workspaceId_periodStart_idx" ON "billing_adjustment"("workspaceId", "periodStart");

CREATE TABLE "infra_cost_config" (
  "id" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "monthlyCostMinor" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "allocationDimension" TEXT NOT NULL,
  "notes" TEXT,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "infra_cost_config_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "infra_cost_config_category_key" ON "infra_cost_config"("category");

CREATE TABLE "metering_run_record" (
  "id" TEXT NOT NULL,
  "windowKey" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "windowEnd" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL,
  "collectedCount" INTEGER NOT NULL DEFAULT 0,
  "unavailableCount" INTEGER NOT NULL DEFAULT 0,
  "errorSummary" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "metering_run_record_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "metering_run_record_windowKey_key" ON "metering_run_record"("windowKey");
CREATE INDEX "metering_run_record_startedAt_idx" ON "metering_run_record"("startedAt");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "workspace_plan_history",
  "pricing_version",
  "pricing_rate",
  "usage_aggregate",
  "workspace_budget_config",
  "workspace_usage_alert",
  "billing_statement",
  "billing_line_item",
  "billing_adjustment",
  "infra_cost_config",
  "metering_run_record"
TO cloud_app;
