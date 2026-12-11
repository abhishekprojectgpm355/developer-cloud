# PostgreSQL R3 Runtime Regression Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R3-R1` | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Execution Context

- **Container:** `developer-cloud-pg17-trixie-hardened-test-postgres-1` (`ID=71575b44b0496a31c908b3bcda53bb2da2b41ed091eab89d7fc7c2a3e860be7c`)
- **Run ID:** `trixie-r3-20261128T113252Z-7fd35786`
- **Hardening Matrix:** `25 PASS, 1 EVIDENCE GAP` (`R3-AC21`), `0 FAIL`, `0 BLOCKED`

## 2. Regression Summary

- **PostgreSQL Security & Role Boundaries:**
  - `SET LOCAL ROLE cloud_app` enforced read access (`APP_READ:1050`) and rejected DDL (`42501`).
  - `HBA_DirectLoginBlocked=PASS (exit=2)`.
- **Synthetic Restore & Snapshot Equivalence (`R3-R1-D / F / G / H / J`):**
  - Ownership-preserving `pg_restore` into `developer_cloud_r3_restore_verified` (`OWNER cloud_bootstrap`, `REVOKE ALL FROM PUBLIC`, `GRANT CONNECT TO cloud_migrator, cloud_app`) exited `0`.
  - Data (`1050`), constraints, indexes, and ACLs (`aclexplode` grantor/grantee) matched `developer_cloud` 100%.
- **Stability & Health:**
  - `Health=healthy`, `RestartCount=0`, `OOMKilled=false` throughout all regression stages.

## 3. Conclusion

No regressions were introduced by `cap_drop: [ALL]`, `read_only: true`, `tmpfs`, or `pids_limit: 100`.
