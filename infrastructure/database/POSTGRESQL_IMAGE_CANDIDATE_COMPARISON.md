# PostgreSQL Official Image Candidate Comparison (`R2-P3` – `R2-P4`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`PLANNING ONLY — NO IMAGES PULLED`**

---

## 1. Official PostgreSQL 17 Image Candidates (Docker Hub `library/postgres`, `task-1335`)

| Candidate Tag | PG Version | Base OS | Multi-Arch Manifest Digest | `linux/amd64` Platform Digest | Published (UTC) | `amd64` Size | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | ---: | :--- |
| **`17.12-bookworm`** *(Current)* | `17.12` | Debian 12 (`bookworm`, glibc) | `sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` | `sha256:c7a16500f728a9c09731e772f228ee7a29615585e8019772f05b620522f62d03` | `2026-11-24T10:09:44Z` | `162,528,658` B | Current pinned image; already latest `17-bookworm`. |
| **`17.12-trixie`** / `17-trixie` / `17` | `17.12` | Debian 13 (`trixie`, newer glibc/OpenSSL/zlib/libxml2) | `sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9` | `sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7` | `2026-11-26T19:07:51Z` | `167,327,217` B | **Primary Upgrade Candidate:** Newer Debian 13 base; actual CVE reduction unverified until pulled & scanned in `R2`. |
| `17.12-alpine3.24` / `17-alpine` | `17.12` | Alpine 3.24 (`musl` libc) | `sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73` | `sha256:e80acae3f1109e8e4533618b594918936f2858c63afc7204c4773148a673add8` | `2026-11-21T22:07:59Z` | `117,363,495` B | **Not Recommended Default:** `musl` vs `glibc` collation/locale incompatibility with existing Bookworm `PGDATA` requires logical dump/restore. |

---

## 2. Remediation Strategy Comparison (`R2-P4`)

- **Option A (Update `17-bookworm` digest):** Already on latest `17.12-bookworm` (`2026-11-24`); waiting for next Bookworm security rebuild will address `libpam*` and `zstd` (`31` fixed rows) with zero collation risk.
- **Option B (Move to `postgres:17.12-trixie` — Recommended Official Candidate):** Keeps official Docker Library provenance, `PostgreSQL 17.12`, and Debian `glibc` lineage, while moving to Debian 13 (`trixie`) packages. **Must** test `glibc` collation version compatibility (`pg_collation_actual_version`) and scan with Trivy/Syft in isolated `R2` validation before touching Main.
- **Option C (Custom hardened image):** High maintenance burden, loses official Docker Library rebuild cadence; not preferred as default.
- **Option D (Documented temporary risk treatment for genuinely unfixed Bookworm CVEs):** Required alongside Option A/B for any `will_not_fix` / `fix_deferred` OS packages with low runtime reachability (`zlib1g` MiniZip `CVE-2023-45853`, `gosu` `CVE-2025-68121`).
