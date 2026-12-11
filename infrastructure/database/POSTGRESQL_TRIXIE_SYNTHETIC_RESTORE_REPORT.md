# PostgreSQL Trixie Synthetic Backup & Restore Report (`R2-C11`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS (CANDIDATE-LOCAL SYNTHETIC REHEARSAL ONLY)**

- **Backup (`pg_dump -U cloud_migrator -d developer_cloud -n cloud -Fc`):**
  - Artifact: `D:\developer-cloud\infrastructure\security\reports\trixie-synthetic-backup.dump` (`17,902` bytes, SHA-256 `6CE477002241C6D497783EEEB752CE052C73E0F688B036EFADEEE200CFA60CA4`).
- **Restore (`pg_restore` into `developer_cloud_trixie_restore_test`, `steps/1580`):**
  - Created disposable DB with `REVOKE ALL ON DATABASE developer_cloud_trixie_restore_test FROM PUBLIC;`.
  - Restored via `cloud_bootstrap` (`--no-owner`), transferred `cloud` schema ownership to `cloud_migrator`, and verified `SET ROLE cloud_app` query: `1050|cff0745cba1eda06d9af2ce80b7efd74dfd92eeb45412037e91c9ef32fbedfdf` (**100% match** including PK/FK/Unique/Unicode/JSONB).
  - Verified `pg_hba.conf` still blocks direct `cloud_app` connection to `developer_cloud_trixie_restore_test` (`exit 2`).
- **Boundary:** Not Sprint `0.2.4.10` acceptance, not Main disaster recovery validation, and not cross-distribution migration proof.
