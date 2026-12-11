-- Sprint 10F-A: Beta Invitations, Abuse Reporting & Feature Gates

ALTER TABLE "platform_beta_control"
  ADD COLUMN "maxBetaUsers" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN "featureGatesJson" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "beta_invitation" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenPrefix" TEXT NOT NULL,
  "note" TEXT,
  "invitedByUserId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "usedByUserId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "beta_invitation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "beta_invitation_tokenHash_key" ON "beta_invitation"("tokenHash");
CREATE INDEX "beta_invitation_email_idx" ON "beta_invitation"("email");
CREATE INDEX "beta_invitation_expiresAt_idx" ON "beta_invitation"("expiresAt");

CREATE TABLE "abuse_report" (
  "id" TEXT NOT NULL,
  "reporterEmail" TEXT,
  "reporterUserId" TEXT,
  "targetType" TEXT NOT NULL,
  "targetValue" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "reviewedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "abuse_report_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "abuse_report_status_createdAt_idx" ON "abuse_report"("status", "createdAt");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "beta_invitation", "abuse_report" TO cloud_app;
