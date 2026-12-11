# PostgreSQL R3 Residual Evidence Closure Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R3-R1` | **Date (UTC):** `2026-11-28` | **Status:** `CLOSED (3/4 R2 GAPS)`

## 1. R2 Runtime Evidence Gaps Addressed

Prior to R3, [POSTGRESQL_TRIXIE_RUNTIME_TEST_MATRIX.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_TRIXIE_RUNTIME_TEST_MATRIX.md) recorded `16 PASS` and `4 EVIDENCE GAP` (`TRIXIE-RT14`, `TRIXIE-RT15`, `TRIXIE-RT16`, `TRIXIE-RT17`).

| Control ID | Prior R2 Status | R3 / R3-R1 Evidence | Updated Status |
| --- | --- | --- | --- |
| `TRIXIE-RT14` | `EVIDENCE GAP` | Hardened `pg_dump` / `pg_restore` synthetic fixture (`trixie-hardened-synthetic-backup.dump`, `Size=17594`, `TOC_Lines=28`) | `PASS` |
| `TRIXIE-RT15` | `EVIDENCE GAP` | Ownership-preserving `pg_restore` (`--exit-on-error --single-transaction`) `ExitCode=0` | `PASS` |
| `TRIXIE-RT16` | `EVIDENCE GAP` | Snapshot equivalence (`DATA:1050`, `CONS`, `IDXS`, `ACLS` 100% match) + `cloud_app` DDL denied (`42501`) + `HBA_DirectLoginBlocked=PASS (exit=2)` | `PASS` |
| `TRIXIE-RT17` | `EVIDENCE GAP` | Not executed in isolated R3 scope | `EVIDENCE GAP` |

## 2. Updated Runtime Matrix Totals

- **Before R3-R1:** `16 PASS, 4 EVIDENCE GAP, 0 FAIL, 0 BLOCKED`
- **After R3-R1:** `19 PASS, 1 EVIDENCE GAP` (`TRIXIE-RT17`), `0 FAIL, 0 BLOCKED`
- **Hardening Matrix (`R3`):** `25 PASS, 1 EVIDENCE GAP` (`R3-AC21`), `0 FAIL, 0 BLOCKED`
- **Security Audit Matrix:** Unchanged at `45 PASS, 4 EVIDENCE GAP, 1 FAIL` (`SEC-AC43` remains `FAIL` until R5 Main remediation).
