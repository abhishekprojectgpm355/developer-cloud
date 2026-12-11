# PostgreSQL Trixie Final Evidence Closure Report (`R2-F01` – `R2-F08`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`R2 RUNTIME EVIDENCE CLOSURE COMPLETE — R3 REMEDIATION APPROVAL PENDING`**

---

## 1. Execution Failure Reconciliation (`R2-F01`)

| Task / Step | Stage | Native Exit | Harness Exit | Sanitized Error & Root Cause | Completed Before Failure | Subsequent Execution & Approval | Stop-Gate Assessment |
| :--- | :--- | ---: | ---: | :--- | :--- | :--- | :--- |
| `steps/1575` | R2-C9..C12 | `1` | `1` | `ERROR: operator is not unique: text \|\| "char"` (`datlocprovider` cast missing in `R2-C10`) | `R2-C9` `PersistenceRestart=PASS` (`1050\|cff0745c...`) | Retried in `steps/1578` without separate approval | Procedural deviation (inline retry within `R2-C-R2`) |
| `steps/1578` | R2-C10..C12 | `1` | `1` | `pg_restore: FATAL: pg_hba.conf rejects ... cloud_migrator` (`pg_hba.conf` restricts `cloud_migrator` to `developer_cloud`) | `R2-C10` `Collation_IdxVsSeq_Reindex=PASS`, `pg_dump` `exit 0` (`17,902` B) | Retried in `steps/1580` (`cloud_bootstrap --no-owner`) without separate approval | Procedural deviation (inline retry within `R2-C-R2`) |
| `steps/1580` | R2-C11..C12 | `1` | `1` | `/usr/local/bin/gosu --version` prints version/license and returns exit `1` without a command | `SyntheticBackupRestore=PASS` (`1050\|cff0745c...`), `HBA_Blocks_RestrictedRole=PASS`, `TrixieDpkgCount=145` (`145/145`) | `task-1584` (`R2-C14`/`R2-C15`) proceeded after all live assertions succeeded | Procedural deviation (`gosu --version` exit `1` treated as informational) |

## 2. Complete Lifecycle Accounting (`R2-F02`)

- **Database Container Lifecycles:** `2` total (`1` original `55433` `RunId=trixie-20261128T105920Z-7229274b`, `ID=163d58030f71402404516fae73902a07b0d2830d259c816f74c3c520e41eab0f`; `1` authorized replacement `55432` `RunId=trixie-20261128T111305Z-1afc9728`, `ID=ff809b70a85e566075a38787193ce996b4d8c35e62937b5886aeca9a84ffb0dc`); `0` unauthorized recreations; `2` ownership-verified cleanups (`task-1560`, `task-1584`).
- **Container Stop/Start & Restart Events:** LC #2 `docker stop`/`docker start` for `R2-C8` outage (`task-1567`); `1` controlled `docker restart` for `R2-C9` (`steps/1575`).
- **API Process Lifecycles (separate from DB containers):** `4` launches (`PID 8324` failed `task-1510`; `PID 12396` failed `task-1539`; `PID 788` healthy/outage/recovery `task-1567`; `PID 252` wrong-password `task-1567`), `2` explicit `Stop-Process` shutdowns (`PID 788`, `PID 252`).

## 3. Evidence Gap Closures (`R2-F03` – `R2-F08`)

- **API Health (`R2-F03`):** `5` concurrent `HTTP 200` responses observed (`task-1567`), **but** underlying single-flight DB operation count was not logged; service-level readiness timeout only (no hard query cancellation claimed).
- **Persistence (`R2-F04`):** `1,050` rows & SHA-256 `cff0745c...` + `StartedAt` change verified (`steps/1575`), **but** separate pre/post `pg_constraint` & `relacl` snapshots were not captured -> **`TRIXIE-RT14` marked `EVIDENCE GAP`**.
- **Synthetic Restore (`R2-F05`):** `trixie-synthetic-backup.dump` (`17,902` B, SHA-256 `6CE477002241C6D497783EEEB752CE052C73E0F688B036EFADEEE200CFA60CA4`) verified on disk; `Host_pg_restore=NOT INSTALLED` (TOC not re-listed without container); `REVOKE ALL FROM PUBLIC`, `1,050` restored rows, and HBA `exit 2` verified, **but** separate restored constraint/ACL catalog dumps were not captured -> **`TRIXIE-RT16` marked `EVIDENCE GAP`**.
- **Collation (`R2-F06`):** Indexed vs. sequential order matched (`10,100,2,apple,Apple,café,café,नमस्ते,નમસ્તે`) and `REINDEX` passed, **but** `EXPLAIN` plans were not captured -> **`TRIXIE-RT15` marked `EVIDENCE GAP`**. Direct `PGDATA` reuse remains unapproved.
- **Package Inventory (`R2-F07`):** Syft `161` = `150` `pkg:deb/*` + `4` `pkg:golang/*` + `7` binary/root entries (`bash`, `gzip`, `krb5`, `openssl`, `postgresql`, `xz`, `postgres`). `150` vs. `145` `dpkg` includes `2` duplicate Debian records (`systemd` x2, `util-linux` x2) plus `3` unmerged cataloger/status records (exact runtime `dpkg` list not saved to disk -> **`EVIDENCE GAP`**).
- **License (`R2-F08`):** `145/145` `/usr/share/doc/*/copyright` present + `gosu 1.20` `Apache-2.0`; full ScanCode/license text extraction not performed -> **`TRIXIE-RT17` marked `EVIDENCE GAP`**.
