# PostgreSQL Remediation Execution Order (`R3` – `R6` & `0.2.4.10`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED SEQUENCE — AWAITING APPROVAL**

1. **Stage 1 (`R3` Isolated Validation):** Test `cap_drop`/`cap_add`, `read_only` + `tmpfs`, `pids_limit: 100` on isolated `postgres:17.12-trixie` (`55432`) + structured Compose security assertions (`SEC-AC43`).
2. **Stage 2 (`R5` Production Packaging):** Build isolated production `@cloud/api` artifact excluding `prisma`/`@prisma/studio-core`/`elkjs`, then scan with Syft/Trivy (`SEC-AC31`, `SEC-AC32`).
3. **Stage 3 (`R4` & `R6`):** Publish `THIRD_PARTY_NOTICES.txt`, close `/usr/share/doc` license evidence (`SEC-AC23`), and add pre-commit secret scanning (`R6`).
4. **Stage 4 (`0.2.4.10` Main Backup/Restore & Upgrade):** Logical backup of Main -> restore into fresh `postgres:17.12-trixie` cluster with data checksums enabled + `R3` hardening.
