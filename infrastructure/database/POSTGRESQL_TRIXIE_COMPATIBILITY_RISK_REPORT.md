# PostgreSQL Trixie Compatibility Risk Report (`R2-B5`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **STATIC ASSESSMENT ONLY (NO CONTAINER STARTED)**

1. **Same Major PG (`17.12`), Major OS Transition (`Debian 12 -> 13`):**
   - **`glibc` `2.36` -> `2.41` & `ICU` `72.1` -> `76.1`:** Collation definitions can change across major `glibc`/`ICU` versions, risking B-tree index corruption if an existing Bookworm `PGDATA` volume is mounted directly without `REINDEX` / `ALTER COLLATION ... REFRESH VERSION` or logical dump/restore.
   - **OpenSSL `3.0` -> `3.5` (`libssl3t64`):** `t64` 64-bit `time_t` transition and newer TLS defaults; compatible with standard `scram-sha-256` and `postgresql.conf`, but requires isolated runtime verification.
   - **PGDATA, Entrypoint, `gosu`, & Compose Limits:** Same `PG_MAJOR=17`, `PGDATA`, `uid=999(postgres)`, `gosu 1.20`, and `1 GiB` / `1 CPU` / `128 MiB` `/dev/shm` footprint (`665 MB` uncompressed vs `652 MB` Bookworm).
2. **Cannot Be Verified Without Isolated Runtime Testing:** Exact `pg_collation_actual_version` behavior, `bootstrap.ps1` `Initialize`/`Verify` (`9/9`), `pg_hba.conf`/`postgresql.conf` startup, Prisma migrations, and `@cloud/api` `/health/ready`.
