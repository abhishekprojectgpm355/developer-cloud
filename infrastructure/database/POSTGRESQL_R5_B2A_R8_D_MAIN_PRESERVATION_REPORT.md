# PostgreSQL R5-B2A-R8-D Main Preservation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-D: Controlled Redirect Hostname Discovery` | **Date (UTC):** `2026-11-29`

---

## 1. Main & Docker Preservation

- **Main Container:** `developer-cloud-postgres-1` (`9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`)
- **StartedAt:** `2026-11-29T14:54:44.3089875Z` | **RestartCount:** `0` | **Health:** `healthy`
- **Docker Inventory:** `4` containers, `4` volumes, `4` networks, `2` images *(unchanged)*
- **Ports (`55432`, `55433`, `4409`):** `0` listeners each
- **Resources (pre-discovery):** Windows `1.862 GiB` free | Docker `3.197 GiB` available (`3.780 GiB` total) | `C:` `154.297 GiB` free | `D:` `6.521 GiB` free

## 2. Repository & Matrix Preservation

- **Baselines (`5/5`):** DevLock (`A6D392F2...EE42`), RtLock (`446A4599...BE6`), BuildScript (`2C068694...`), TestScript (`3EBBD6B1...`), ContentManifest (`F5A73E3F...`) — all verified unchanged.
- **Security Matrix & Progress:** `45 PASS / 4 EVIDENCE GAP / 1 FAIL`; `SEC-AC31` (`FAIL`), `SEC-AC23`/`SEC-AC24`/`SEC-AC32`/`SEC-AC43`/`TRIXIE-RT17`/`R3-AC21` (`EVIDENCE GAP`); `EXCEPTION ACCEPTED — PUBLISHER SIGNATURE UNVERIFIED`; accepted PostgreSQL progress `18/21 (85.7%)`.
