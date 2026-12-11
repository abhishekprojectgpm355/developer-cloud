# PostgreSQL R5-B1 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`  
**Final Status:** **`R5-B1 DESIGN READY — IMAGE ACQUISITION APPROVAL PENDING`**  
**Accepted PostgreSQL Progress:** `18/21 (85.7%)`

---

## 1. Read-Only Preflight Execution Summary

All preflight commands executed cleanly (`exit 0`, zero retries, zero mutations):

1. **Accepted Baselines:** `6/6` SHA-256 verified (`DevLock`, `RtLock`, `BuildScript`, `TestScript`, `FinalBaselineBundle`, `ContentManifest`).
2. **Host & Docker Preflight:** Windows `8,097 MB` RAM (`1,971 MB` free); `C:` `154.81 GB` free; `D:` `6.52 GB` free; Docker `desktop-linux` v29.9.3 (`3.78 GiB`, `4` CPUs, `overlayfs`, `buildx v0.38.1`); `4` containers / `4` volumes / `4` networks / `2` images; Main `9949ec32...` healthy (`RestartCount=0`); ports `55432`/`55433`/`4409` all `0` listeners.
3. **Base Image Provenance (`node:24.22.3-bookworm-slim`, `linux/amd64`):**
   - OCI Index: `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530`
   - `linux/amd64` Manifest: `sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1`
   - Config: `sha256:bf02aa31cbbc82abe0aa534d4cb1be22ea108bd3afd9087dfac4deb691be30d0` (`6,714` B)
   - Compressed layers: `5` layers, `81,065,126` bytes
   - Upstream: `nodejs/docker-node` commit `1274f3ee37d4d0e59d308ea25b83d9e21e4db862` (`24/bookworm-slim`)
4. **Approved Scanners:** Trivy `v0.76.2` (`trivy-db:2`) & Syft `v1.57.2` (referenced from R1 verified binaries; not downloaded or modified).

## 2. Retained Gaps & Boundaries

- `SEC-AC31`: `FAIL` (pending actual Linux artifact verification)
- `SEC-AC32`, `SEC-AC23`, `SEC-AC24`, `SEC-AC43`, `TRIXIE-RT17`, `R3-AC21`: `EVIDENCE GAP`
- Historical Windows file-content and link-integrity gaps retained
- Accepted PostgreSQL progress: `18/21 (85.7%)`
- Image acquisition, image build, container creation, and Main mutation remain **unauthorized** pending explicit R5-B2 approval.
