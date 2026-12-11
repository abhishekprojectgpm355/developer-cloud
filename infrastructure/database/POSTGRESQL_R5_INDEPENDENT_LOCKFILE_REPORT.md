# PostgreSQL R5 Independent Lockfile Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-E` | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Resolution Summary

- **Command:** `pnpm install --lockfile-only --ignore-scripts --prefer-offline` (`exit 0`, `1.65s`, `pnpm v10.11.0`)
- **Independent Lockfile:** `32,763` bytes | `SHA256=446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6`
- **Resolved Packages:** `121` (`178` snapshot headers) vs `341` in development workspace lockfile (`99,687` B, `A6D392F2...`)

## 2. Optional Peer & Version Comparison

- **`@prisma/client@7.10.1`:** Resolves cleanly as `'@prisma/client@7.10.1'` (`L104`, `L606`) — **zero** `prisma` CLI peer binding, **zero** `typescript` peer binding.
- **Version / Integrity / Registry Stability:** Zero unauthorized version drift; `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, `@nestjs/*@11.1.18`, `reflect-metadata@0.2.2`, `rxjs@7.8.2` all match canonical approved versions.
- **Unresolved Mandatory Peers:** `0`.
