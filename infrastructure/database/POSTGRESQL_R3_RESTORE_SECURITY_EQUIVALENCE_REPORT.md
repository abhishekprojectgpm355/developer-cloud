# PostgreSQL R3 Restore Security Equivalence Report (`R3-R1-H`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`100% EQUIVALENCE VERIFIED`**

- **Snapshot Match (`OrigSnap == VerifiedSnap`):**
  - `DATA`: `1050|6d311406f29c57f84246f7dc2bf0a55fd5fe095c75bfbf1d0b23241f9bb2d525`
  - `CONS`: `d27ac669661c105a7984eb352a3025ba4077b55ea29d5be5558525214e856455`
  - `IDXS`: `748ebb21a5c4ced297b66aa121a16e5c7385d3b73488f9081a787a5425012c3f`
  - `ACLS`: `e8f396039e55af20858b0cbaf9d6a6649abc8f6fa9ba4b327973a85a6fac0939`
- **`aclexplode` Equivalence:** Every privilege row on `__r3_parent` and `__r3_persist` matched `owner=cloud_migrator`, `grantor=cloud_migrator`, `grantee=cloud_app` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `opt=false`), and `grantee=cloud_migrator` (all table privileges).
- **Effective Permissions & Policy:** `SET LOCAL ROLE cloud_app` read `1050` rows and failed DDL (`42501`); `HBA_DirectLoginBlocked=PASS (exit=2)`; `datacl={cloud_bootstrap=CTc/cloud_bootstrap,cloud_migrator=c/cloud_bootstrap,cloud_app=c/cloud_bootstrap}` (`PUBLIC` revoked). Limitation: `SET LOCAL ROLE` tests SQL-level ACLs, while `pg_hba.conf` blocks direct `cloud_app` login to non-`developer_cloud` DBs.
