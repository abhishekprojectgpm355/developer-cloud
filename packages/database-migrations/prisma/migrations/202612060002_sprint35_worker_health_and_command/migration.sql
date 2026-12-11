-- Sprint 35: Worker health lifecycle states, safe entrypoint/command overrides, and heartbeat configuration
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'STARTING';
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'DEGRADED';
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'STALLED';
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'STOPPED';
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'FAILED';
ALTER TYPE "ContainerHealthStatus" ADD VALUE IF NOT EXISTS 'RECOVERING';

ALTER TABLE "container_application"
  ADD COLUMN IF NOT EXISTS "entrypointJson" JSONB,
  ADD COLUMN IF NOT EXISTS "commandJson" JSONB,
  ADD COLUMN IF NOT EXISTS "healthHeartbeatPath" TEXT,
  ADD COLUMN IF NOT EXISTS "healthHeartbeatMaxAgeSec" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS "lastHeartbeatAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "healthDetailsJson" JSONB;
