# PostgreSQL R3 Hardening Acceptance Test Matrix (`R3-AC01` – `R3-AC26`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`25 PASS, 1 EVIDENCE GAP`**

| Control ID | Scope | Expected | Observed | Method | Evidence | Status | Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| R3-AC01 | Preflight & Main baseline | Resources >= thresholds, Main 9/9 | Win 1.93GiB, VM 3.16GiB, Main 9/9 (14.19s) | PowerShell & Verify | task-1648.log | **PASS** | None |
| R3-AC02 | Ownership manifest | Validated before/after | RunId trixie-r3-20261128T113252Z-7fd35786 | Test-HardenedOwnershipRecord | task-1661.log | **PASS** | None |
| R3-AC03 | Image provenance | Exact 17.12-trixie, pull_policy=never | sha256:97fb5337... | docker inspect | task-1661.log | **PASS** | No OCI signature |
| R3-AC04 | Structured Compose JSON | All assertions & 5/5 mutations rejected | PASS & 5/5 rejected, AST 0 errors | Assert-HardenedComposeConfig | steps/1657 | **PASS** | Not a Trivy scan |
| R3-AC05 | Capability restrictions | cap_drop=ALL, 5 entrypoint caps | CapDrop=ALL, CapAdd=5, CapBnd=0x0cb | docker inspect & /proc/1/status | task-1661.log | **PASS** | None |
| R3-AC06 | Effective process caps | postgres CapEff = 0 | CapEff=0000000000000000, CapPrm=0 | /proc/1/status | task-1661.log | **PASS** | None |
| R3-AC07 | Non-root PG identity | Uid=999, Gid=999 | Uid=999, Gid=999 | /proc/1/status | task-1661.log | **PASS** | None |
| R3-AC08 | Read-only rootfs | ReadonlyRootfs=True | ReadonlyRootfs=True | docker inspect | task-1661.log | **PASS** | WSL2 Docker Desktop |
| R3-AC09 | Writable path restrict | /etc write fails, /tmp writable | touch /etc exit 1 (RO), /tmp OK | docker exec -u postgres | task-1661.log | **PASS** | None |
| R3-AC10 | tmpfs mounts | /run/postgresql & /tmp 64m noexec,nosuid | Both mounted 65536k rw,nosuid,nodev,noexec | mount | task-1661.log | **PASS** | None |
| R3-AC11 | PID limits | pids_limit=100, peak < 100 | Max=100, observed peak=10 | cgroup pids.current | task-1668.log | **PASS** | Local workload only |
| R3-AC12 | Resource limits | 1g, 1cpu, 128m, no OOM | 18.36-47.39 MiB, OOMKilled=false | docker stats & inspect | steps/1681 | **PASS** | Local workload only |
| R3-AC13 | Seccomp status | Seccomp=2 | Seccomp=2 | /proc/1/status | task-1661.log | **PASS** | Default Docker profile |
| R3-AC14 | No-new-privileges | NoNewPrivs=1 | NoNewPrivs=1 | /proc/1/status | task-1661.log | **PASS** | None |
| R3-AC15 | Network isolation | Dedicated bridge, no Main net | developer-cloud-pg17-trixie-hardened-test_internal | docker inspect | task-1661.log | **PASS** | None |
| R3-AC16 | Loopback exposure | 127.0.0.1:55432:5432 | Loopback-only 55432 | docker inspect | task-1661.log | **PASS** | None |
| R3-AC17 | DB initialization | FRESH & idempotent EXISTING | Both PASS, SCRAM & checksums=on | initialize-database.sql | task-1661.log | **PASS** | None |
| R3-AC18 | Authentication | HBA & passwordless reject | verify-authentication PASS, exit=2 | psql | task-1661.log | **PASS** | None |
| R3-AC19 | Authorization | Roles, perms, 3/3 escal, 8/8 isol | All PASS | SQL suites | task-1661.log | **PASS** | None |
| R3-AC20 | Prisma regression | 14/14 assertions, max=5 timeout | 14/14 PASS, timeout enforced | r3-prisma.mjs | task-1668.log | **PASS** | None |
| R3-AC21 | API health | Live 200, Ready 200/503/200, bad auth 503 | All PASS (single-flight DB count unverified) | http-health-helper.mjs | task-1668.log | **EVIDENCE GAP** | xact_commit_delta=12 != op count |
| R3-AC22 | Persistence | 1050 rows, CONS/IDXS/ACLS match | All 4 hashes identical across restart | steps/1668 | task-1668.log | **PASS** | Controlled restart only |
| R3-AC23 | Synthetic restore | Ownership-preserving restore & ACLs | 100% match in developer_cloud_r3_restore_verified | pg_restore | steps/1681 | **PASS** | Same-cluster only |
| R3-AC24 | Collation evidence | EXPLAIN Index Only & Seq Scan, REINDEX | Both plans & identical order, REINDEX PASS | EXPLAIN | task-1668.log | **PASS** | Direct PGDATA unapproved |
| R3-AC25 | Ownership cleanup | Hardened resources removed, ports 0 | 71575b44... removed, ports 0 | Test-HardenedOwnershipRecord | task-1693.log | **PASS** | None |
| R3-AC26 | Final Main preservation | 4/4/4/2, FP match, Verify 9/9 | 100% FP match, Main Verify 9/9 (14.60s) | bootstrap.ps1 | task-1693.log | **PASS** | None |

**R3 Matrix Totals (`26` Controls):** `25` `PASS` | `0` `FAIL` | `0` `BLOCKED` | `1` `EVIDENCE GAP` (`R3-AC21` single-flight DB op count)
