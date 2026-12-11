# PostgreSQL Trixie Candidate SBOM Report (`R2-B4`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Scanner:** Syft `v1.57.2`

- **Artifact:** `D:\developer-cloud\infrastructure\security\reports\syft-trixie-candidate.spdx.json` (`1,521,598` bytes, SHA-256 `B9C74A657ACB0544D5AF3F6E4F40D7ADBC9761831994BDDA296F2001488887AA`)
- **Component Totals:** **`161`** SPDX packages (`150` `pkg:deb/*`, `4` `pkg:golang/*`, `7` container/OS entries) vs. Bookworm **`169`** (`156` `pkg:deb/*`, `4` `pkg:golang/*`).

| Component | Bookworm (`17-bookworm`) | Trixie (`17.12-trixie`) |
| :--- | :--- | :--- |
| `postgresql-17` | `17.12-1.pgdg12+1` | `17.12-1.pgdg13+1` |
| `libc6` (`glibc`) | `2.36-9+deb12u14` | `2.41-12+deb13u5` |
| `ICU` | `libicu72` (`72.1-3+deb12u1`) | `libicu76` (`76.1-4`) |
| `OpenSSL` | `libssl3` (`3.0.22-1~deb12u2`) | `libssl3t64` (`3.5.9-1~deb13u1`) |
| `libxml2` | `2.9.14+dfsg-1.3~deb12u6` | `2.12.7+dfsg+really2.9.14-2.1+deb13u3` |
| `libsqlite3-0` | `3.40.1-2+deb12u2` | `3.46.1-7+deb13u2` |
| `libkrb5-3` | `1.20.1-2+deb12u5` | `1.21.3-5+deb13u2` |
| `libpam0g` | `1.5.2-6+deb12u2` | `1.7.0-5` |
| `zlib1g` / `libzstd1` | `1:1.2.13.dfsg-1` / `1.5.4+dfsg2-5` | `1:1.3.dfsg+really1.3.1-1+deb13u1` / `1.5.7+dfsg-1` |
| `gosu` (`stdlib`) | `1.20` (`go1.24.6`) | `1.20` (`go1.24.6`) |
