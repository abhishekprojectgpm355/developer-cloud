# PostgreSQL R3 Package & License Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R3-R1-K` (`steps/1686`, exit `0`) | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Runtime Package Export & Syft Reconciliation

- **Exported Inventory:** [trixie-runtime-packages.txt](file:///d:/developer-cloud/infrastructure/security/reports/trixie-runtime-packages.txt)
  - **Runtime `dpkg` Count:** `145` (`UniqueNames=145`)
  - **SHA-256:** `CB7F8F6E445B3A84FDD6627C28EEEF84401771C86A17B60F2F70BF03948981D7`
- **Syft Deb SBOM Reconciliation (`SyftDebCount=150`):**
  - `145` installed runtime packages
  - `+ 2` Syft duplicate entries (`systemd x2`, `util-linux x2`)
  - `+ 3` source/uninstalled package records (`InSyftNotRuntime=[gcc-14, libzstd, shadow]`, `InRuntimeNotSyft=[]`)
  - **Total:** `150` (100% reconciled)

## 2. Copyright & Binary Integrity Inspection

Inspected `/usr/share/doc/*/copyright` inside the hardened Trixie container for core runtime components:

| Package | Observed License |
| --- | --- |
| `postgresql-17` | `PostgreSQL` |
| `libc6` | `LGPL-2.1+` |
| `libssl3t64` | `OpenSSL` / `Apache-2.0` |
| `libicu76` | `MIT` |
| `bash` | `GPL-3.0+` |
| `zlib1g` | `Zlib` |

- **`/usr/local/bin/gosu` SHA-256:** `b1892636c281590f34bc63c1118f058cd9de66c4ea463772e3909672d8b302ac`
