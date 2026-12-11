# PostgreSQL R3 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R3-R1` | **Date (UTC):** `2026-11-28` | **Status:** `COMPLETE`

## 1. Execution Ledger (R3-R1)

| Step / Task | Scope | Exit Code | Key Verified Output |
| --- | --- | --- | --- |
| `steps/1677` (`R3-R1-B/C/D/E`) | Ownership, resource preflight, Main `3/3` FP, backup integrity | `0` | `trixie-hardened-synthetic-backup.dump` (`Size=17594`, `SHA256=440D92E462E12569770ABEC1E9B949FF824D842F02AFFEBD2E8C86C3FA084EB7`, `TOC_Lines=28`) |
| `steps/1681` (`R3-R1-D/F/G/H/J`) | `aclexplode` diagnosis, `developer_cloud_r3_restore_verified`, ownership-preserving `pg_restore`, snapshot equivalence, role/HBA checks | `0` | `pg_restore_ExitCode=0`, `OrigSnap == VerifiedSnap` (`DATA:1050`, `CONS`, `IDXS`, `ACLS` 100% match), `APP_READ:1050`, DDL denied (`42501`), `HBA_DirectLoginBlocked=PASS (exit=2)`, `PID_OBS=7` (`47.39MiB / 1GiB`) |
| `steps/1686` (`R3-R1-K`) | Runtime package export, Syft reconciliation, license & `gosu` hash check | `0` | `RuntimeDpkgCount=145`, `SyftDebCount=150` (`145 + 2 + 3`), `gosu` SHA-256 `b1892636c281590f34bc63c1118f058cd9de66c4ea463772e3909672d8b302ac` |
| `task-1693` (`R3-R1-M/N`) | Ownership-verified cleanup, port/inventory check, Main Verify | `0` | `PortsReleasedCheck: 55432=0 \| 55433=0 \| 4409=0`, `Containers=4 Volumes=4 Networks=4 Images=2`, `Main Verify 9/9 PASS` (`14.60 seconds`) |

## 2. Gate Status

- **Accepted PostgreSQL Progress:** `18/21 (85.7%)`
- **Next Gate:** `R3 ISOLATED HARDENING VALIDATION COMPLETE — R5 APPROVAL PENDING`
- **Unauthorized Actions:** R4/R5/R6 remediation, Main upgrade, and production deployment remain unauthorized.
