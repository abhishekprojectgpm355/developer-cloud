# PostgreSQL Third-Party Notices Draft & Compliance Checklists

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`

---

## 1. Conditional License Exception Register

| Component & Version | SPDX | Intended Usage | Controls Required | Redistribution Allowed? | Owner Approval |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `elkjs@0.11.1` | `EPL-2.0` | Transitive via `prisma` -> `@prisma/studio-core` (dev/migration only) | Exclude `prisma` / `@prisma/studio-core` / `elkjs` from production runtime artifacts (`R5`). | Not for core runtime; dev-only | Existing conditional exception; prod exclusion **PENDING** |
| `@img/sharp-win32-x64@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | Windows dev image optimization via `next` -> `sharp` | Not shipped in Linux prod; re-audit Linux `sharp` / `libvips` binary before prod image build. | Requires LGPL-3.0 compliance if distributed | **Owner review required before prod** |
| `caniuse-lite@1.0.30001828` | `CC-BY-4.0` | Browser compat data via `next` | Include CC-BY-4.0 attribution in Third-Party Notices. | Yes, with attribution | Pending notice adoption |
| `graceful-fs@4.2.12` | `BlueOak-1.0.0` | Transitive via `@prisma/dev` | Exclude `@prisma/dev` from prod runtime (`R5`). | Yes, with notice | Pending |
| `postgres@3.4.7` | `Unlicense` | Transitive via `prisma` peer | Exclude `prisma` CLI from prod runtime (`R5`). | Yes | Pending |

---

## 2. Draft Third-Party Attribution Notices (Hosted & Frontend)

- **PostgreSQL 17.12:** *Portions Copyright (c) 1996-2025, PostgreSQL Global Development Group; Portions Copyright (c) 1994, The Regents of the University of California (PostgreSQL License).*
- **caniuse-lite (CC-BY-4.0):** *Contains browser support data from Can I Use (`caniuse-lite`), licensed under CC-BY-4.0.*
- **Apache-2.0 / MIT / BSD / ISC Components:** Preserve upstream copyright notices and `Apache-2.0` `NOTICE` files for any distributed frontend/client bundles.

---

## 3. Compliance Checklists

- **Hosted-Service Checklist:**
  - [x] Zero AGPL, SSPL, BUSL, or non-commercial dependencies in workspace (`pnpm licenses list --json`).
  - [ ] Exclude `prisma` / `@prisma/studio-core` / `elkjs@0.11.1` from production API container (`R5`).
  - [ ] Generate Linux production artifact SBOM once production image is built (`R1` + `R5`).
- **Distribution Checklist:**
  - [ ] Include generated `THIRD_PARTY_NOTICES.txt` in any distributed client/container artifact (`R4`).
  - [ ] Verify Debian GPL/LGPL source-offer process if PostgreSQL container images are ever redistributed (`R4`).
