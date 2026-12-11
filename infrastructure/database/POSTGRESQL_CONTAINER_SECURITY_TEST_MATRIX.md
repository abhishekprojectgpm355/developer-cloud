# PostgreSQL Container Security & License Test Matrix (`SEC-AC01` – `SEC-AC50`)

**Sprint:** `0.2.4.9` | **Status:** `R2 CANDIDATE SECURITY EVALUATION COMPLETE — ISOLATED VALIDATION APPROVAL PENDING` | **Date (UTC):** `2026-11-28`

| Control ID | Requirement | Method | Type | Expected | Observed | Evidence | Status | Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| SEC-AC01 | Main baseline captured | docker inspect & psql | Live (RO) | Fingerprints recorded | ID, .env, RoleCred, Schema, ACL recorded | task-1121.log | **PASS** | None |
| SEC-AC02 | Initial Main Verify 9/9 | bootstrap.ps1 -Mode Verify | Live (Main) | 9/9 PASS | 9/9 PASS (16.44s) | task-1121.log | **PASS** | None |
| SEC-AC03 | Source and dependency fingerprints captured | Get-FileHash | Static | SHA-256 recorded | 10 manifest/config hashes recorded | task-1254.log | **PASS** | None |
| SEC-AC04 | Docker context and inventory verified | docker context/ps/vol/net/images | Static/Live | desktop-linux & 4/4/4/1 | Verified | task-1254.log | **PASS** | None |
| SEC-AC05 | Scanner provenance and versions verified | Cosign v3.1.6 verify-blob + zip hash | Static | Publisher auth & exe hashes | Cosign v3.1.6 (trust anchor); Trivy v0.76.2 & Syft v1.57.2 Verified OK | task-1260.log / task-1269.log | **PASS** | Cosign v3.1.6 used bounded trust-anchor exception |
| SEC-AC06 | Scanner license eligibility reviewed | Upstream license review | Static | Apache-2.0 verified | Cosign/Trivy/Syft Apache-2.0 verified | POSTGRESQL_SECURITY_TOOLING_ACQUISITION_REPORT.md | **PASS** | None |
| SEC-AC07 | Scanner database freshness verified | Trivy DB metadata.json | Static | DB age <= 24h | Trivy DB v2 UpdatedAt 2026-11-28T07:04:51Z (3.19h old) | task-1277.log | **PASS** | None |
| SEC-AC08 | Scanner privacy and privilege requirements reviewed | Env vars & local docker source | Static | Local-only, telemetry off | TRIVY_DISABLE_TELEMETRY=true, SYFT_CHECK_FOR_APP_UPDATE=false | task-1277.log | **PASS** | None |
| SEC-AC09 | Exact PostgreSQL image identity verified | docker image inspect | Static | Pinned digest match | postgres@sha256:1eff563f... | task-1277.log | **PASS** | None |
| SEC-AC10 | Linux architecture and OS inventory verified | dpkg-query & /etc/os-release | Live (RO) | linux/amd64, Debian 12, 155 pkgs | Verified (PostgreSQL 17.12) | task-1126.log | **PASS** | None |
| SEC-AC11 | PostgreSQL image vulnerability scan completed | Trivy image scan (--offline-scan) | Static | CVE report | 621 CVEs (4 Crit, 141 High, 242 Med, 200 Low, 34 Unk) | task-1277.log / trivy-postgres-image.json | **PASS** | None |
| SEC-AC12 | Critical findings individually assessed | CVE triage | Static | All Critical assessed | All 4 Critical CVEs assessed in Findings Register | POSTGRESQL_VULNERABILITY_FINDINGS_REGISTER.md | **PASS** | None |
| SEC-AC13 | High findings individually assessed | CVE triage | Static | All High assessed | All 141 High rows (58 groups) assessed in Findings Register | POSTGRESQL_VULNERABILITY_FINDINGS_REGISTER.md | **PASS** | None |
| SEC-AC14 | Vendor backports and advisory applicability reviewed | Trivy DB v2 + dpkg-query | Static | Debian pgdg12 versions | Debian FixedVersion & unfixed status mapped | POSTGRESQL_VULNERABILITY_FINDINGS_REGISTER.md | **PASS** | None |
| SEC-AC15 | Full dependency vulnerability audit completed | pnpm audit | Offline | 0 known vulns | No known vulnerabilities found (exit 0) | task-1131.log | **PASS** | None |
| SEC-AC16 | Production dependency audit completed | pnpm audit --prod | Offline | 0 known vulns | No known vulnerabilities found (exit 0) | task-1131.log | **PASS** | None |
| SEC-AC17 | Existing overrides reviewed | pnpm -r why effect | Offline | effect@3.22.1 active | Verified 3.22.1 via @prisma/config | task-1135.log | **PASS** | None |
| SEC-AC18 | Native binary provenance reviewed | pnpm why sharp/engines | Offline | Platform binaries documented | @img/sharp-win32-x64 & @prisma/engines | task-1135.log | **PASS** | Linux sharp binary not built yet |
| SEC-AC19 | PostgreSQL image SBOM generated | Syft SPDX JSON | Static | Machine-readable SBOM | 169 SPDX packages (156 deb, 4 go); reconciled with 155 dpkg | task-1277.log / syft-postgres-image.spdx.json | **PASS** | None |
| SEC-AC20 | Application dependency SBOM generated | Syft SPDX JSON | Static | Machine-readable SBOM | 342 pkgs (pnpm-lock.yaml) + 1 pkg (packages/database) | task-1277.log / syft-workspace-lockfile.spdx.json | **PASS** | Prod runtime image not built yet |
| SEC-AC21 | Direct dependency licenses reviewed | pnpm licenses list | Offline | Approved SPDX | All direct deps MIT/Apache-2.0 | task-1131.log | **PASS** | None |
| SEC-AC22 | Transitive dependency licenses reviewed | pnpm licenses list --json | Offline | All SPDX classified | 12 SPDX groups classified | task-1131.log | **PASS** | Deep file scan needs ScanCode/follow-up |
| SEC-AC23 | Linux container component licenses reviewed | dpkg-query, Syft SBOM & /usr/share/doc | Static/Live | Full OS license analysis | 155/155 /usr/share/doc/*/copyright present; ScanCode deep scan not run | POSTGRESQL_LIGHTWEIGHT_LICENSE_EVIDENCE_REPORT.md | **EVIDENCE GAP** | Copyright presence != complete license analysis |
| SEC-AC24 | Native binary licenses reviewed | @img/sharp-win32-x64 | Offline | Windows & Linux native binaries | Windows binary verified; Linux @img/sharp-linux-x64 unbuilt | POSTGRESQL_THIRD_PARTY_NOTICES_DRAFT.md | **EVIDENCE GAP** | Linux binary unverified until prod build |
| SEC-AC25 | SPDX expressions correctly evaluated | AND/OR evaluation | Static | Apache-2.0 AND LGPL-3.0-or-later | Evaluated accurately | POSTGRESQL_COMMERCIAL_LICENSE_AUDIT_REPORT.md | **PASS** | None |
| SEC-AC26 | Commercial hosted-service implications reviewed | Hosted analysis | Static | 0 AGPL/SSPL/BUSL | Verified 0 AGPL/SSPL/BUSL | POSTGRESQL_COMMERCIAL_LICENSE_AUDIT_REPORT.md | **PASS** | None |
| SEC-AC27 | Redistribution obligations reviewed | Distribution checklist | Static | Obligations documented | Drafted in notices report | POSTGRESQL_THIRD_PARTY_NOTICES_DRAFT.md | **PASS** | None |
| SEC-AC28 | Conditional license exceptions documented | Exception register | Static | 5 conditional items | elkjs, sharp, caniuse-lite, graceful-fs, postgres | POSTGRESQL_THIRD_PARTY_NOTICES_DRAFT.md | **PASS** | None |
| SEC-AC29 | Unknown or restricted licenses identified | pnpm licenses list | Offline | 0 unknown/AGPL/SSPL | 0 unknown/AGPL/SSPL | task-1131.log | **PASS** | None |
| SEC-AC30 | Third-party notices prepared | Draft notices | Static | Notice draft created | POSTGRESQL_THIRD_PARTY_NOTICES_DRAFT.md | POSTGRESQL_THIRD_PARTY_NOTICES_DRAFT.md | **PASS** | Draft pending adoption |
| SEC-AC31 | Migration-only dependency isolation assessed | pnpm -r why elkjs | Offline | Verify elkjs exclusion | elkjs@0.11.1 enters prod peer closure via prisma peer (SEC-F04) | task-1135.log | **FAIL** | Requires R5 prod exclusion |
| SEC-AC32 | Production artifact coverage accurately documented | Artifact check | Static | Production artifact verified | Production runtime artifact not yet built/verified | POSTGRESQL_COMMERCIAL_LICENSE_AUDIT_REPORT.md | **EVIDENCE GAP** | Prod image not yet built |
| SEC-AC33 | Effective process identity reviewed | /proc/1/status | Live (RO) | postgres uid=999 gid=999 | Uid=999 Gid=999 verified | task-1141.log | **PASS** | Entrypoint starts root then drops via gosu |
| SEC-AC34 | Privileged mode and capabilities reviewed | docker inspect | Live (RO) | Privileged=False, CapDrop reviewed | Privileged=False; CapDrop=none (SEC-F02) | task-1126.log | **PASS** | CapDrop improvement in R3 |
| SEC-AC35 | No-new-privileges and isolation controls reviewed | docker inspect | Live (RO) | no-new-privileges:true | SecurityOpt=no-new-privileges:true | task-1126.log | **PASS** | WSL2 != prod Linux |
| SEC-AC36 | Mounts and filesystem exposure reviewed | docker inspect | Live (RO) | Configs :ro, data RW | pg_hba/postgresql.conf RW=False; Rootfs=RW | task-1126.log | **PASS** | Read-only rootfs in R3 |
| SEC-AC37 | Network and published ports reviewed | docker inspect | Live (RO) | 127.0.0.1:5432, bridge | 127.0.0.1:5432 on cloud_internal | task-1126.log | **PASS** | None |
| SEC-AC38 | HBA, authentication, and TLS status reviewed | pg_hba.conf & postgresql.conf | Static | SCRAM, HBA, TLS status | scram-sha-256 enforced; TLS off & 0.0.0.0/0 HBA (SEC-F03) | pg_hba.conf | **PASS** | TLS/CIDR prod blocker |
| SEC-AC39 | Resource limits and connection limits reviewed | docker inspect & postgresql.conf | Static/Live | 1g, 1cpu, 128m, max_conn=50 | 1g/1cpu/128m set; PidsLimit=null (SEC-F02) | task-1126.log | **PASS** | PidsLimit in R3 |
| SEC-AC40 | Health, restart, shutdown, and logging controls reviewed | compose.yaml | Static | Healthcheck, 60s stop, 10m/3 logs | All configured | compose.yaml | **PASS** | None |
| SEC-AC41 | Persistent storage and durability reviewed | postgresql.conf & volume | Static/Live | fsync/synchronous_commit on | On; Main checksums disabled (SEC-F05) | postgresql.conf | **PASS** | Checksums in 0.2.4.10 |
| SEC-AC42 | Secret delivery and exposure risks reviewed | compose.yaml & .env | Static | Env vars gitignored | Gitignored; Docker inspect env risk noted | task-1131.log | **PASS** | None |
| SEC-AC43 | Configuration scanning and applicability reviewed | Trivy config (R1-C1) & Manual review | Static | Automated & manual config scan | trivy config exited 0 (0 IaC files detected in compose/; Compose YAML not covered); manual review complete | trivy-infra-config.json / steps/1318 | **EVIDENCE GAP** | Trivy detected 0 config files |
| SEC-AC44 | Repository secret exposure reviewed | PowerShell secret scan | Offline | 0 real secret hits | 254 files scanned, 0 real hits | task-1131.log | **PASS** | No git-history scanner yet |
| SEC-AC45 | No unauthorized source or dependency changes | SHA-256 comparison | Static | 0 source/lockfile changes | 0 source/manifest/lockfile changes | task-1254.log / task-1286.log | **PASS** | None |
| SEC-AC46 | No unauthorized infrastructure changes | Docker inventory | Live (RO) | 4/4/4/1 unchanged | Unchanged | task-1286.log | **PASS** | None |
| SEC-AC47 | Main fingerprints and inventory preserved | R1-V0 vs Final comparison | Live (RO) | 100% match | 100% match | task-1265/1286 | **PASS** | None |
| SEC-AC48 | Final Main Verify 9/9 | bootstrap.ps1 -Mode Verify | Live (Main) | 9/9 PASS | 9/9 PASS (16.52s) | task-1286.log | **PASS** | None |
| SEC-AC49 | Findings and remediation plan complete | FINDINGS & PLAN docs | Static | R1-R6 documented | 7 findings & R1-R6 documented | POSTGRESQL_SECURITY_REMEDIATION_PLAN.md | **PASS** | None |
| SEC-AC50 | Sanitized evidence bundle complete | REVIEW_BUNDLE.txt | Static | Generated, scanned, SHA-256 | Generated & scanned (0 leaks) | POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE.txt | **PASS** | None |

**Matrix Totals (`50` Controls):** `45` `PASS` | `0` `BLOCKED` | `4` `EVIDENCE GAP` (`SEC-AC23`, `SEC-AC24`, `SEC-AC32`, `SEC-AC43`) | `1` `FAIL` (`SEC-AC31`) | `0` `PENDING APPROVAL`
