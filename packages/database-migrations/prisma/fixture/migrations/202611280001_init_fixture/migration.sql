-- Reviewed test-only fixture migration in cloud schema.
CREATE TABLE "cloud"."prisma_integration_fixture" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prisma_integration_fixture_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prisma_integration_fixture_code_key"
    ON "cloud"."prisma_integration_fixture"("code");
