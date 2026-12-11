CREATE TABLE "cloud"."__r1_rollback_probe" (
    "id" INTEGER NOT NULL,

    CONSTRAINT "__r1_rollback_probe_pkey" PRIMARY KEY ("id")
);

INSERT INTO "cloud"."__r1_rollback_probe" ("id") VALUES (1);

DO $$
BEGIN
    RAISE EXCEPTION 'R1_INTENTIONAL_EXECUTION_FAILURE';
END $$;
