-- Sprint 43A: Database Privilege Closure
-- Prevent future migrations from accidentally granting blanket privileges to cloud_app,
-- and protect Prisma migration history metadata from runtime role access.

ALTER DEFAULT PRIVILEGES FOR ROLE "cloud_migrator" IN SCHEMA "cloud" REVOKE ALL ON TABLES FROM "cloud_app";
REVOKE ALL ON TABLE "cloud"."_prisma_migrations" FROM "cloud_app";
