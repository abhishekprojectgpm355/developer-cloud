-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'OPEN', 'PAID', 'VOID', 'UNCOLLECTIBLE');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('CHARGE', 'PAYMENT', 'CREDIT_ADJUSTMENT', 'DEBIT_ADJUSTMENT', 'REFUND', 'VOID_REVERSAL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SubscriptionStatus" ADD VALUE 'PENDING_ACTIVATION';
ALTER TYPE "SubscriptionStatus" ADD VALUE 'PAST_DUE';
ALTER TYPE "SubscriptionStatus" ADD VALUE 'EXPIRED';

-- AlterTable
ALTER TABLE "workspace_plan_assignment" ADD COLUMN     "gracePeriodEndsAt" TIMESTAMP(3),
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "lastBilledPeriodStart" TIMESTAMP(3),
ADD COLUMN     "lastRenewalAttemptAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "workspace_billing_profile" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "billingAddressLine1" TEXT,
    "city" TEXT,
    "state" TEXT,
    "postalCode" TEXT,
    "countryCode" TEXT NOT NULL DEFAULT 'IN',
    "taxIdOptional" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_billing_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoice" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "statementId" TEXT,
    "planVersionId" TEXT NOT NULL,
    "pricingVersionId" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "subtotalMinor" INTEGER NOT NULL DEFAULT 0,
    "adjustmentMinor" INTEGER NOT NULL DEFAULT 0,
    "totalAmountMinor" INTEGER NOT NULL DEFAULT 0,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "isSandbox" BOOLEAN NOT NULL DEFAULT true,
    "taxDisclaimer" TEXT NOT NULL DEFAULT 'TEST — NOT A TAX INVOICE',
    "lineItemsSnapshot" JSONB NOT NULL DEFAULT '[]',
    "billingProfileSnapshot" JSONB NOT NULL DEFAULT '{}',
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_ledger_entry" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "statementId" TEXT,
    "adjustmentId" TEXT,
    "paymentSessionId" TEXT,
    "entryType" "LedgerEntryType" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "createdByUserId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_session" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "planVersionId" TEXT,
    "provider" TEXT NOT NULL,
    "providerSessionId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "checkoutUrl" TEXT,
    "idempotencyKey" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_event" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "signatureValid" BOOLEAN NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "errorSummary" TEXT,
    "rawPayload" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspace_billing_profile_workspaceId_key" ON "workspace_billing_profile"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoice_invoiceNumber_key" ON "billing_invoice"("invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoice_idempotencyKey_key" ON "billing_invoice"("idempotencyKey");

-- CreateIndex
CREATE INDEX "billing_invoice_workspaceId_periodStart_status_idx" ON "billing_invoice"("workspaceId", "periodStart", "status");

-- CreateIndex
CREATE UNIQUE INDEX "billing_ledger_entry_idempotencyKey_key" ON "billing_ledger_entry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "billing_ledger_entry_workspaceId_createdAt_idx" ON "billing_ledger_entry"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "billing_ledger_entry_invoiceId_idx" ON "billing_ledger_entry"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_session_providerSessionId_key" ON "payment_session"("providerSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_session_idempotencyKey_key" ON "payment_session"("idempotencyKey");

-- CreateIndex
CREATE INDEX "payment_session_workspaceId_createdAt_idx" ON "payment_session"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_webhook_event_createdAt_idx" ON "payment_webhook_event"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_event_provider_eventId_key" ON "payment_webhook_event"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_plan_assignment_idempotencyKey_key" ON "workspace_plan_assignment"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "workspace_billing_profile" ADD CONSTRAINT "workspace_billing_profile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice" ADD CONSTRAINT "billing_invoice_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_ledger_entry" ADD CONSTRAINT "billing_ledger_entry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_ledger_entry" ADD CONSTRAINT "billing_ledger_entry_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "billing_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_session" ADD CONSTRAINT "payment_session_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_session" ADD CONSTRAINT "payment_session_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "billing_invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
