# PostgreSQL R5-B2A-R1 Preflight Recovery & Hold Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R1: Targeted Gate 1 Recovery` | **Date (UTC):** `2026-11-29`  
**Final Status:** **`R5-B2A HOLD — EXACT BLOCKER IDENTIFIED`** *(stopped before Gate 3 image acquisition)*  
**Accepted PostgreSQL Progress:** `18/21 (85.7%)` *(unchanged)*

---

## 1. Preserved Original Gate 1 Failure

- **Transcript Location:** `transcript.jsonl` line `2344` (`step_index: 2347`, `2026-11-29T15:24:43Z`–`15:24:56Z`)
- **Exact Failed Command:**
  ```powershell
  $wslMem = wsl -d docker-desktop grep -E 'MemTotal|MemAvailable' /proc/meminfo 2>&1
  ```
- **Native Exit Code:** `1`
- **Sanitized Error:** `wsl : /bin/sh: MemAvailable: not found`
- **Discipline Confirmation:** Execution stopped immediately; no automatic retry occurred; no image was pulled and no container was created.

---

## 2. Approved Gate 1 Recovery Execution (`task-2350`, `exit 0`)

Executed once using `& wsl.exe -d docker-desktop --exec cat /proc/meminfo` with unrounded KiB threshold checks:

| Gate 1 Check | Threshold | Measured Value | Status |
| --- | --- | --- | --- |
| Accepted baselines (`7/7`) | Exact SHA-256 | `7/7` matched (`DevLock`, `RtLock`, `BuildScript`, `TestScript`, `FinalBaselineBundle`, `ContentManifest`, `R5B1Bundle` `31,956` B) | ✅ PASS |
| Windows artifact content manifest | `F5A73E3F...` | `4,463` files, `87,803,821` B, `319` links, `SHA256=F5A73E3F...F479` | ✅ PASS |
| `.env` / `pg_hba.conf` / `postgresql.conf` | Preserved | `0859AF32...` (`853` B) / `98C8B188...` (`909` B) / `AD9E1A07...` (`934` B) | ✅ PASS |
| Windows available memory | `>= 1.500 GiB` | `1.958 GiB` | ✅ PASS |
| Docker available memory (`wsl.exe --exec cat /proc/meminfo`) | `>= 2.000 GiB` (`2,097,152 KiB`) | `3.212 GiB` (`3,368,424 KiB` of `3.780 GiB` / `3,963,448 KiB`) | ✅ PASS |
| Engine correlation (`docker info` vs `wsl`) | Match | `DockerMemTotalBytes=4058570752` (~`3,963,448 KiB`), `DockerName=docker-desktop`, `WSLHostname=docker-desktop` | ✅ PASS |
| `C:` / `D:` free disk | `>= 5 GiB` / `>= 3 GiB` | `154.809 GiB` / `6.521 GiB` | ✅ PASS |
| Docker inventory & Main | `4/4/4/2`, healthy | `4` containers, `4` volumes, `4` networks, `2` images; Main `9949ec32...` `healthy`, `RestartCount=0`, `StartedAt=2026-11-29T14:54:44.3089875Z` | ✅ PASS |
| Ports `55432`, `55433`, `4409` | `0` listeners | `0`, `0`, `0` | ✅ PASS |
| Approved tools (`cosign` `3.1.6`, `syft` `1.57.2`, `trivy` `0.76.2`) | R1 baselines | `0A5ABB35...`, `5C9D2BA5...`, `DD07ADF8...` | ✅ PASS |

---

## 3. Exact Blockers Identified (Stopped Before Image Acquisition)

### Blocker 1 (Gate 2 — §4 Provenance / Cryptographic Signature Blocker)
- **Registry & Digest Integrity (Verified):** `INDEX_AMD64_DIGEST=sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1`; OCI attestation manifest `sha256:bbd1de49c5bba4d1b1608a0f19503df0b26001ddf6854064ff1c56a1a40d14b9` (`https://spdx.dev/Document` + `https://slsa.dev/provenance/v0.2`).
- **Cryptographic Signature Check (`task-2358`):**
  ```powershell
  & "D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe" verify --certificate-oidc-issuer-regexp='.*' --certificate-identity-regexp='.*' "docker.io/library/node@sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1"
  ```
  - **Native Exit Code:** `10`
  - **Sanitized Error:** `Error: no signatures found`
- **Limitation:** Docker Official Images (`docker.io/library/node`) publish unsigned BuildKit OCI attestation manifests in the image index rather than Cosign/Sigstore cryptographic image signatures. Per §4 (*"Do not treat the existence of an attestation manifest as cryptographic verification... If no supported publisher signature verification mechanism is available, document the exact limitation and stop before image acquisition for review"*), execution stopped before `docker pull`.

### Blocker 2 (Gate 5 Pre-Observed — §7 Stale Trivy Vulnerability Database)
- **Trivy DB Metadata (`D:\developer-cloud\infrastructure\security\cache\trivy\db\metadata.json`):**
  - `UpdatedAt`: `2026-11-28T07:04:51.381284779Z`
  - `NextUpdate`: `2026-11-29T07:04:51.381284438Z`
- **Age at Checkpoint (`2026-11-29T15:27:43Z`):** **`32.38 hours`** (`> 24 hours` maximum policy). Per §4/§7, no Trivy database refresh is authorized without separate approval.

---

## 4. State & Retained Gaps

- **No image pulled, no inspection container created, no files or Main modified.**
- **Retained Gaps:** `SEC-AC31` (`FAIL`), `SEC-AC32`, `SEC-AC23`, `SEC-AC24`, `SEC-AC43`, `TRIXIE-RT17`, `R3-AC21` (`EVIDENCE GAP`), historical Windows content/link integrity gaps, and accepted PostgreSQL progress `18/21 (85.7%)`.
