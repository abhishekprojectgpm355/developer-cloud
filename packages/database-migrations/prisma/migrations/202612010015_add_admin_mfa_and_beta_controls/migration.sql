-- Sprint 10E: Administrator TOTP MFA & Controlled Beta Safeguards

ALTER TABLE "platform_admin_member"
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecretEncrypted" TEXT,
  ADD COLUMN "mfaRecoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "mfaEnrolledAt" TIMESTAMP(3),
  ADD COLUMN "mfaVerifiedAt" TIMESTAMP(3);

CREATE TABLE "platform_beta_control" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL DEFAULT 'global',
  "inviteOnlyRegistration" BOOLEAN NOT NULL DEFAULT false,
  "requireVerifiedEmail" BOOLEAN NOT NULL DEFAULT true,
  "maxWorkspacesPerUser" INTEGER NOT NULL DEFAULT 5,
  "emergencyAdmissionFrozen" BOOLEAN NOT NULL DEFAULT false,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "platform_beta_control_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_beta_control_key_key" ON "platform_beta_control"("key");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_beta_control" TO cloud_app;
