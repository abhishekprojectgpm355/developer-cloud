# PostgreSQL Trixie Isolated Runtime Validation Report (`R2-C5` – `R2-C15`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Candidate:** `postgres:17.12-trixie@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9`  
**Status:** **`R2 TRIXIE ISOLATED RUNTIME VALIDATION COMPLETE — REMEDIATION REVIEW PENDING`**

1. **Cluster Initialization (`R2-C5`, `task-1567`):** `PostgreSQL 17.12 (Debian 17.12-1.pgdg13+1)`, `Debian GNU/Linux 13 (trixie)`, `glibc 2.41`, `OpenSSL 3.5.9`, `Uid/Gid=999`, `PGDATA=/var/lib/postgresql/data`, `data_checksums=on`, `password_encryption=scram-sha-256`, `FRESH` + idempotent `EXISTING` init PASS.
2. **Security Regression (`R2-C6`, `task-1567`):** `verify-authentication.sql`, `verify-roles.sql`, `test-permissions.sql`, passwordless rejection (`exit 2`), `3/3` escalation blocking, and `8/8` cluster isolation PASS.
3. **Prisma Regression (`R2-C7`, `task-1567`):** `14/14` assertions PASS (`cloud_app`/`cloud_migrator` identities, CRUD, `23505` unique, array & interactive tx commit/rollback, DDL denial, `_prisma_migrations` read/write denial, actual pool `max=5` acquisition timeout, `$disconnect()`, `pg_stat_activity=0`).
4. **Application Health (`R2-C8`, `task-1567`):** `API_PID=788` (`127.0.0.1:4409 -> 127.0.0.1:55432`): `live` `200` (`78ms`, `no-store`, `{"status":"ok"}`), `ready` `200` (`223ms`, `no-store`, `{"status":"ok","checks":{"database":"up"}}`), single-flight burst `200,200,200,200,200`, outage `live=200`/`ready=503` (`121ms`), recovery `ready=200` (`79ms`), wrong-password (`BadAuthAPI_PID=252`) `ready=503` (`146ms`). Note: service-level readiness checks observed; hard query cancellation not claimed.
5. **Persistence (`R2-C9`, `steps/1575`):** `1,050` rows (`cff0745cba1eda06d9af2ce80b7efd74dfd92eeb45412037e91c9ef32fbedfdf`) identical across `docker restart` (`StartedAt` changed, same container ID `ff809b70...`).
