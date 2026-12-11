# PostgreSQL R3 Restore Failure Diagnosis Report (`R3-R1-A` & `R3-R1-D`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Task:** `task-1668` (`exit 1`)

- **Failed Command & Error:** `if ($restSnap -ne $beforeSnap) { throw "Restored snapshot mismatch!" }` after `pg_restore -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud_r3_restore_test --no-owner`.
- **Matching Fingerprints:** `DATA` (`1050|6d311406...`), `CONS` (`d27ac669...`), `IDXS` (`748ebb21...`).
- **Mismatched ACL Fingerprint:** `e8f396039e55af20858b0cbaf9d6a6649abc8f6fa9ba4b327973a85a6fac0939` (original) vs. `1fca09d7983592121fb0882357ca650566ccdd65e0b265d7976f0628dd792b88` (failed restore).
- **`aclexplode` Root Cause (`steps/1681`):** `--no-owner` caused `pg_restore` to create `__r3_parent` and `__r3_persist` with `relowner=cloud_bootstrap` and grantor `cloud_bootstrap`, whereas the original fixture had `relowner=cloud_migrator` and grantor `cloud_migrator`. `trixie-hardened-synthetic-backup.dump` (`17,594` B, SHA-256 `440D92E4...`, `28` TOC lines) already contained `cloud_migrator` ownership and ACL entries.
