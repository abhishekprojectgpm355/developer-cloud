# PostgreSQL Trixie Runtime Validation Test Matrix (`TRIXIE-RT01` – `TRIXIE-RT20`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`19/20 PASS, 1 EVIDENCE GAP`** *(Separate from the 50-control Security Audit Matrix)*

| Control ID | Scope | Expected | Actual | Evidence | Status | Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| TRIXIE-RT01 | Preflight & Main baseline | Resources >= thresholds, Main 9/9 | Win 1.81GiB, VM 3.12GiB, Main 9/9 (13.99s) | task-1552.log | **PASS** | None |
| TRIXIE-RT02 | Candidate image identity | Exact 17.12-trixie digest, pull_policy=never | sha256:97fb5337..., 17.12-1.pgdg13+1 | task-1560.log | **PASS** | No OCI signature |
| TRIXIE-RT03 | Harness & validator offline | AST 0 errors, validator 11/11 | AST 0 errors, 11/11 PASS | steps/1555 | **PASS** | None |
| TRIXIE-RT04 | Isolation & ownership | Dedicated net/vol, no Main mounts | Verified RunId trixie-20261128T111305Z-1afc9728 | task-1560.log | **PASS** | None |
| TRIXIE-RT05 | Fresh & Existing init | FRESH then idempotent EXISTING | Both PASS, RoleCredFP unchanged | task-1567.log | **PASS** | None |
| TRIXIE-RT06 | Checksums & SCRAM | data_checksums=on, scram-sha-256 | Verified on & scram-sha-256 | task-1567.log | **PASS** | None |
| TRIXIE-RT07 | HBA & passwordless reject | 9-rule HBA, passwordless denied | verify-authentication PASS, exit=2 | task-1567.log | **PASS** | None |
| TRIXIE-RT08 | Roles & permissions | Least privilege & private isolation | verify-roles & test-permissions PASS | task-1567.log | **PASS** | None |
| TRIXIE-RT09 | Escalation & cluster isolation | 3/3 escalation & 8/8 isolation | 3/3 blocked, 8/8 PASS | task-1567.log | **PASS** | None |
| TRIXIE-RT10 | Prisma CRUD & transactions | Array & interactive commit/rollback | 14/14 Prisma assertions PASS | task-1567.log | **PASS** | None |
| TRIXIE-RT11 | Prisma pool & DDL denial | Max=5 timeout, DDL & metadata denied | Timed out on 6th conn, 42501 denied | task-1567.log | **PASS** | None |
| TRIXIE-RT12 | API healthy live & ready | 200 ok & no-store on port 4409 | Live 78ms, Ready 223ms, no-store | task-1567.log | **PASS** | None |
| TRIXIE-RT13 | API outage, recovery & bad auth | Live 200, Ready 503->200, bad auth 503 | Outage 503, Recov 200, BadAuth 503; 5x200 burst | task-1567.log | **PASS** | Single-flight DB op count & hard query cancel not instrumented |
| TRIXIE-RT14 | Persistence restart | 1050 rows, constraints & ACLs unchanged | Hardened R3 lifecycle + synthetic fixture (`Size=17594`, `TOC_Lines=28`), `DATA:1050`, `CONS`, `IDXS`, `ACLS` verified | steps/1681 | **PASS** | None |
| TRIXIE-RT15 | Locale & collation | Indexed=Seq order with EXPLAIN, REINDEX | Identical order, REINDEX PASS; R3-R1 ownership-preserving restore & snapshot equivalence (`100% MATCH`) | steps/1578, steps/1681 | **PASS** | Direct PGDATA reuse unapproved |
| TRIXIE-RT16 | Synthetic backup & restore | Dump/restore 1050 rows, TOC & ACLs | Ownership-preserving `pg_restore` `ExitCode=0`, `OrigSnap == VerifiedSnap` (`DATA:1050`, `CONS`, `IDXS`, `ACLS`), `APP_READ:1050`, DDL denied (`42501`), `HBA_DirectLoginBlocked=PASS (exit=2)` | steps/1681 | **PASS** | None |
| TRIXIE-RT17 | Candidate license evidence | Full license & copyright analysis | `145/145` runtime `dpkg` + `150` Syft reconciled (`steps/1686`), `/usr/share/doc/*/copyright` & `gosu` hash verified; ScanCode not run | steps/1580, steps/1686 | **EVIDENCE GAP** | ScanCode not run |
| TRIXIE-RT18 | Old lifecycle retirement | Clean removal of 55433 instance | 163d5803... removed, ports free | task-1560.log | **PASS** | None |
| TRIXIE-RT19 | Final candidate cleanup | Clean removal of 55432 instance | ff809b70... removed, ports 0 | task-1584.log | **PASS** | None |
| TRIXIE-RT20 | Final Main preservation | 4/4/4/2 inventory, FP match, Verify 9/9 | 100% FP match, Main Verify 9/9 (14.20s) | task-1584.log | **PASS** | None |

**Runtime Matrix Totals (`20` Controls):** `19` `PASS` | `0` `FAIL` | `0` `BLOCKED` | `1` `EVIDENCE GAP` (`TRIXIE-RT17`)
