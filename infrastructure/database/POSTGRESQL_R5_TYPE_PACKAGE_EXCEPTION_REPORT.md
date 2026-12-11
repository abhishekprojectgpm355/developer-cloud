# PostgreSQL R5 Type Package Exception Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R1` / `R5-A-R5-R2` | **Date (UTC):** `2026-11-28` | **Status:** `QUALIFIED APPROVAL (INDEPENDENT RUNTIME ARTIFACT ONLY)`

## 1. Corrected Dependency Classification

- `@prisma/adapter-pg@7.10.1` → direct `dependencies`: `@types/pg@8.23.1` → direct `dependencies`: `@types/node: "*"` (`@types/node@26.6.11`) → direct `dependencies`: `undici-types: "~8.9.0"` (`undici-types@8.9.0`).
- **Correction:** These are **ordinary mandatory transitive `dependencies`** of `@types/pg@8.23.1`, not optional peer dependencies.

## 2. Exception Verification Evidence

| Package | Version | License | Scripts | JS Files | `.d.ts` Files | Lockfile Integrity / Audit |
| --- | --- | --- | --- | --- | --- | --- |
| `@types/node` | `26.6.11` | `MIT` | `{}` (none) | `0` | `89` | `RuntimeProdAuditExit=0` |
| `undici-types` | `8.9.0` | `MIT` | `NONE` | `0` | `45` | `sha512-KTDyRTYX8sWmKXAikPHHSyc63CRPETMctyjKFupcC6OBLXT3xsN0e9aF7m+mIXutFWpUXuedtowG7iLOzp0kQg==`; `RuntimeProdAuditExit=0` |

- Development compilation continues to use `@types/node@24.19.4` in `devDependencies`. This conditional exception applies **only** to the independent runtime artifact and does not authorize general dependency drift.
