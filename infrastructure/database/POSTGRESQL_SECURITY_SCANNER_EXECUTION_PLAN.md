# PostgreSQL Security Scanner Execution Plan (`R1-P`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — NOT EXECUTED**

---

## 1. Trivy Scan Execution Proposal (`v0.76.2`)

- **Target Image Identity:** `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` (local Docker Engine via `desktop-linux` named pipe; no remote pull; no Docker socket mount into a container).
- **DB Source & Freshness:** Public GHCR `ghcr.io/aquasecurity/trivy-db:2`; cache in `D:\developer-cloud\infrastructure\security\cache\trivy`; refresh before scan (`<= 24h` max age); `--disable-telemetry` & `--skip-version-check` set.
- **Proposed Commands (DO NOT RUN WITHOUT APPROVAL):**
```powershell
$trivy = 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy.exe'
$cache = 'D:\developer-cloud\infrastructure\security\cache\trivy'
$repDir = 'D:\developer-cloud\infrastructure\security\reports'
$env:TRIVY_DISABLE_TELEMETRY = 'true'

# A. Local PostgreSQL image CVE scan (JSON, all severities, no suppression)
& $trivy image --cache-dir $cache --skip-version-check --image-src docker --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format json --output (Join-Path $repDir 'trivy-postgres-image.json') 'postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7'

# B. Source Compose & database config scan (no .env files)
& $trivy config --cache-dir $cache --skip-version-check --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format json --output (Join-Path $repDir 'trivy-config.json') 'D:\developer-cloud\infrastructure\compose' 'D:\developer-cloud\infrastructure\database\config'

# C. Lockfile dependency scan
& $trivy fs --cache-dir $cache --skip-version-check --scanners vuln --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format json --output (Join-Path $repDir 'trivy-lockfile.json') 'D:\developer-cloud\pnpm-lock.yaml'
```

---

## 2. Syft SBOM Execution Proposal (`v1.57.2`)

- **Proposed Commands (SPDX JSON, local-only, no external upload):**
```powershell
$syft = 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\syft.exe'
$repDir = 'D:\developer-cloud\infrastructure\security\reports'
$env:SYFT_CHECK_FOR_APP_UPDATE = 'false'

# 1. Exact local PostgreSQL image SBOM
& $syft 'docker:postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7' -o ('spdx-json=' + (Join-Path $repDir 'sbom-postgres-image.spdx.json'))

# 2. Full workspace lockfile SBOM (distinct from a verified runtime filesystem SBOM)
& $syft 'file:D:\developer-cloud\pnpm-lock.yaml' -o ('spdx-json=' + (Join-Path $repDir 'sbom-workspace-lockfile.spdx.json'))
```
- **Scope Note:** Production runtime vs. migration/dev closure SBOMs require `pnpm deploy --prod` staging or lockfile filtering; a production container image SBOM remains `PENDING` until a production API image is built.

---

## 3. ScanCode License Analysis Proposal (`v32.5.0`)

- **Scope:** Narrowly target conditional packages (`packages/database/node_modules/.pnpm` paths for `elkjs`, `@img/sharp*`, `caniuse-lite`, `graceful-fs`, `postgres`) and extracted container `/usr/share/doc/*/copyright` (extracted via read-only `docker cp` from Main or approved disposable container after separate approval — never scanning `C:\` or `.env*`, never executing extracted scripts).
- **Privacy & Trust Boundary:** Native `trivy.exe` / `syft.exe` talk to the local Docker Desktop named pipe (`npipe:////./pipe/dockerDesktopLinuxEngine`) under the user's Windows context; **zero** project files, SBOMs, or credentials leave the machine.
