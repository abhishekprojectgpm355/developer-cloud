# PostgreSQL Trixie Runtime Execution Evidence Report (`R2-C`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`

| Task / Step | Stage | Exit | Summary |
| :--- | :--- | :--- | :--- |
| `task-1480` | R2-C0 / C1 / C3 | `0` | Reconciled 18 new CVEs (`7H/8M/3L`, 69 rows), preflight, `Main Verify 9/9` (`18.43s`). |
| `steps/1489` | R2-C4 | `0` | Harness AST (`0` errors, `348` tokens), exit-code & ownership fail-closed unit tests PASS. |
| `task-1500` | R2-C5 / C6 (LC #1) | `0` | Started LC #1 (`163d5803...`, `55433`), `FRESH`/`EXISTING` init, `verify-*` SQL, `3/3` escalation, `6/6` denied isolation. |
| `task-1510` | R2-C7 / C8 (LC #1) | `1` | `R2-C7` Prisma PASS; `R2-C8` failed (`Conflicting DATABASE_URL is not permitted`, `PID 8324`). |
| `steps/1532` | R2-C-R1-D/E | `0` | Added `New-TrixieApiProcessEnvironment`, AST (`0` errors, `746` tokens), offline tests PASS. |
| `task-1539` | R2-C-R1-F / C8 (LC #1) | `1` | `8/8` cluster isolation & `14/14` Prisma gaps closed; `R2-C8` failed (`Unexpected POSTGRES_PORT. Only 5432 or 55432 is permitted`, `PID 12396`). |
| `task-1552` | R2-C-R2-B/C/E | `0` | Old ownership verified, `55432`/`4409` free, `Main Verify 9/9` (`13.99s`). |
| `steps/1555` | R2-C-R2-D | `0` | Actual built `loadRuntimeDatabaseConfig` offline suite `11/11` PASS; AST `0` errors. |
| `task-1560` | R2-C-R2-F/G/H | `0` | Retired LC #1 (`163d5803...`); started LC #2 (`ff809b70...`, `55432`). |
| `task-1567` | R2-C5..C8 (LC #2) | `0` | Full `R2-C5`, `R2-C6` (`8/8`), `R2-C7` (`14/14`), `R2-C8` (`PID 788`/`252` on `4409`) PASS. |
| `steps/1575` | R2-C9 | `1` | `PersistenceRestart=PASS` (`1050` rows); `R2-C10` hit `datlocprovider \|\| text` cast error (fixed in `steps/1578`). |
| `steps/1578` | R2-C10 / C11 | `1` | `Collation_IdxVsSeq_Reindex=PASS`; `pg_restore -U cloud_migrator` blocked by HBA (corrected in `steps/1580`). |
| `steps/1580` | R2-C11 / C12 | `1` | `SyntheticBackupRestore=PASS` (`1050` rows), `TrixieDpkgCount=145` (`145/145` copyright), `gosu --version` printed `1.20`/`Apache-2.0` (exited `1` as usage). |
| `task-1584` | R2-C14 / C15 | `0` | Cleaned LC #2 (`ff809b70...`), `55432/55433/4409=0`, `4/4/4/2` inventory, `Main Verify 9/9` (`14.20s`). |
