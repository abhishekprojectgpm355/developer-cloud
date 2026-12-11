# PostgreSQL R5 Main Preservation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-C` | **Date (UTC):** `2026-11-28` | **Status:** `PASS (READ-ONLY)`

## 1. Main PostgreSQL Identity & Configuration

Verified via read-only `docker inspect` and file hashes:

- **Container ID:** `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` (exact match)
- **Image:** `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` (exact match)
- **StartedAt:** `2026-11-28T09:22:44.3787001Z` (exact match)
- **RestartCount:** `0` | **Status:** `running` | **Health:** `healthy`
- **Volume:** `developer-cloud_postgres_data` | **Network:** `developer-cloud_cloud_internal`
- **Root `.env` SHA-256:** `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` (`853` bytes, unchanged)
- **`.gitignore` SHA-256:** `D2E6DE2429A8C0131DB69654E82A38F53D07C675B38822BABC9215C78AFD2194` (`537` bytes, unchanged)
- **`pnpm-lock.yaml` SHA-256:** `48D5984E7A5CBD64D2141F318AD0E610DAEC4C14B28B9F0F93B19F418A50BC28` (`99,476` bytes, unchanged)

## 2. Docker Inventory, Ports & Reused Verification Evidence

- **Docker Inventory:** `Containers=4 | Volumes=4 | Networks=4 | PostgresImages=2` (exact match)
- **Ports Released:** `55432=0 | 55433=0 | 4409=0`
- **Historical Fingerprints (Reused from `task-1693`):**
  - `RoleCredFP`: `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e`
  - `SchemaFP`: `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac`
  - `AclFP`: `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530`
- **Main Verify:** Reused `task-1693` `Main Verify 9/9 PASS` (`14.60 seconds`); not re-run during read-only `R5-P1`.

## 3. Remaining Migration & Vulnerability Risks (`R5-P1-L`)

- **Trixie CVEs:** `2` Critical, `99` High remain unresolved (`218` unique CVEs; container hardening does not resolve package CVEs).
- **Main PostgreSQL Gaps:** Bookworm vulnerabilities (`4` Critical, `141` High), Main data checksums disabled, Main TLS disabled, Main backup/recovery pending. Separate decision gate required before any Main migration.
