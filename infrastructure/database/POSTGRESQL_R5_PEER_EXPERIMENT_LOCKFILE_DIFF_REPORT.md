# PostgreSQL R5 Peer Experiment Lockfile Diff Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2-F` | **Date (UTC):** `2026-11-28` | **Status:** `VERIFIED`

## 1. Lockfile Differences Across `E0` – `E4`

- **`E0` vs `E1`:** `0` bytes difference (`99,687` B, `SHA256=A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42`).
- **`E0` vs `E2` / `E3` / `E4`:** `+1` byte (`99,688` B, `SHA256=5516778D0DF1C949ACA3E94F57B9937226B990C5E31523F0331DD2F1ECB214CD`).
  - The **only** change was `settings.autoInstallPeers: true` → `settings.autoInstallPeers: false`.
  - All `341` package snapshots, versions, integrity hashes, registry sources, and `@prisma/client@7.10.1(prisma@7.10.1(...))` peer bindings remained **100% identical** (`dbProd=158`, `apiProd=254`, `migProd=138`, `webProd=55`; `elkjs@0.11.1` present in `dbProd` and `apiProd`).
