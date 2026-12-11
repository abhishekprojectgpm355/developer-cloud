# PostgreSQL R5-B1 Resource Budget Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`

---

## 1. Host & Docker Measured Baseline (2026-11-29)

| Resource | Measured Value |
| --- | --- |
| **Windows Physical RAM** | `8,097 MB` total / `1,971 MB` free |
| **Docker Engine (`desktop-linux`, v29.9.3)** | `4,058,570,752` bytes (~`3.78 GiB`) RAM, `4` CPUs, `overlayfs`, `buildx v0.38.1` |
| **Drive `C:` (Docker VHDX / system)** | `73.04 GB` used / **`154.81 GB` free** |
| **Drive `D:` (workspace / reports)** | `3.48 GB` used / **`6.52 GB` free** |
| **Existing Docker Inventory** | `4` containers, `4` volumes, `4` networks, `2` images (`postgres:17-bookworm` `652 MB`, `postgres:<none>` `671 MB`) |

---

## 2. Linux Packaging Resource Budget (Estimated vs Measured)

| Budget Item | Basis | Value |
| --- | --- | --- |
| **Base image acquisition (`node:24.22.3-bookworm-slim` `linux/amd64`)** | **Measured** (OCI manifest) | `81,065,126` bytes (~`77.3 MiB` compressed), ~`210–240 MB` unpacked |
| **Build dependency cache (`dev-deps-fetch` + `rt-deps-fetch`)** | **Estimated** | `~450–650 MB` (`pnpm` stores + `turbo` + TypeScript + Prisma engines) |
| **Peak Docker build disk consumption (BuildKit layers + stores)** | **Estimated** | `~1.2–1.6 GB` on `C:` (`154.81 GB` free — < 1.1% of available `C:` space) |
| **Final runtime image size (`runtime` stage)** | **Estimated** | `~290–330 MB` (`node:24.22.3-bookworm-slim` + `~87.8 MB` runtime artifact) |
| **Peak Docker build memory** | **Estimated** | `~1.2–1.8 GiB` (within `3.78 GiB` Docker VM limit; single-arch `linux/amd64` only) |
| **Scanner DB storage (`trivy-db:2`)** | **Estimated** | `~60–90 MB` (existing local Trivy cache on `C:`) |
| **Repo-local evidence & SBOM output on `D:`** | **Estimated** | `< 25 MB` (well within `6.52 GB` free on `D:`) |
| **Expected build + scan execution time** | **Estimated** | `2–4 minutes` (fetch + offline build + Syft + Trivy) |

**Bounded Build Strategy:** Build strictly for `--platform linux/amd64` sequentially (no concurrent multi-arch builds, no parallel container starts), keeping peak memory well below `3.78 GiB` and leaving Main PostgreSQL undisturbed.
