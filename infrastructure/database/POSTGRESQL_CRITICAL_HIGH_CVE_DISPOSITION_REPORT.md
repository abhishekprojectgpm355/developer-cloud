# PostgreSQL Critical & High CVE Disposition Report (`R2-P0` – `R2-P2`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`  
**Raw Scan Artifact:** `D:\developer-cloud\infrastructure\security\reports\trivy-postgres-image.json` (`3,291,877` bytes, SHA-256 `BBC5769FF0FA556FF560305A8FC9E53DC2F4E571116BCC257DC44DEE79F14023`)  
**Target Image:** `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` (`debian 12.15` + `usr/local/bin/gosu` `go1.24.6`)  
**Scanner / DB:** Trivy `0.76.2`, `trivy-db:2` (`UpdatedAt=2026-11-28T07:04:51.381284779Z`)

---

## 1. Normalized Totals (`R2-P0`)

- **Total Finding Rows:** `621` (`263` unique CVE IDs): `560` `debian` OS rows + `61` `gobinary` (`usr/local/bin/gosu`) rows.
- **By Severity:** `CRITICAL=4`, `HIGH=141` (`62` unique High CVE IDs), `MEDIUM=242`, `LOW=200`, `UNKNOWN=34`.
- **High Rows by Vendor Status (`task-1335`):** `affected=92`, `fix_deferred=18`, `fixed=31` (`92 + 18 + 31 = 141`).
- **High Rows by Severity Source:** Debian advisory (`120` rows), NVD (`21` rows).

---

## 2. Critical Vulnerability Assessment (`R2-P1` — `4` Findings)

| CVE | Component & Installed Version | Vulnerable Functionality | Vendor / Bookworm Status | Fixed Version | Runtime Exposure & Prerequisites | Disposition |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`CVE-2023-45853`** | `zlib1g` (`1:1.2.13.dfsg-1`, source `zlib`) | MiniZip `zipOpenNewFileInZip4_64` integer/heap overflow | Debian Security Tracker marks `zlib` **`ignored` / `will_not_fix`** in Bookworm (MiniZip contrib is not built/exposed in `zlib1g`; separate `minizip` package is not installed) | None in `zlib1g` | PostgreSQL links `zlib1g` for compression, not MiniZip. | **Not Affected in Runtime (`zlib1g` Debian Bookworm)** |
| **`CVE-2025-68121`** (`GO-2026-4337`) | `usr/local/bin/gosu` embedded Go `stdlib` (`v1.24.6`) | `crypto/tls` session resumption cert validation bypass when `ClientCAs`/`RootCAs` are mutated | Upstream Go fixed in `1.24.13`, `1.25.7`, `1.26.0-rc.3` | `1.24.13+` (requires rebuilt `gosu` in base image) | `gosu` `1.20` only drops `root` -> `postgres` (`uid=999`) at entrypoint startup; performs no TLS networking. Updating host Go would **not** patch `gosu`. | **Fix Available Upstream / Low Runtime Exposure** |
| **`CVE-2025-7458`** | `libsqlite3-0` (`3.40.1-2+deb12u2`, source `sqlite3`) | `sqlite3KeyInfoFromExprList` integer overflow via crafted `ORDER BY` SQL | Debian Bookworm `affected` / no Bookworm DSA fix | None in Bookworm (`3.41.2` / `3.42.0` upstream) | PostgreSQL does not execute SQLite SQL queries. | **No Vendor Fix Available (Bookworm) / Low Exposure** |
| **`CVE-2026-6653`** | `libxml2` (`2.9.14+dfsg-1.3~deb12u6`) | `xmlParseInternalSubset` use-after-free DoS via crafted XML | Debian Bookworm `affected` / no Bookworm DSA fix | None in Bookworm | Reachable only if untrusted XML documents are parsed via PostgreSQL XML functions. | **No Vendor Fix Available (Bookworm) / Conditional Exposure** |

---

## 3. High Vulnerability Disposition Summary (`R2-P2` — `141` Rows / `62` Unique CVEs)

1. **Fix Available in Debian Bookworm / Upstream (`31` rows):**
   - `libpam0g`, `libpam-modules`, `libpam-modules-bin`, `libpam-runtime` (`1.5.2-6+deb12u2` -> `1.5.2-6+deb12u3`): `CVE-2025-6020` (`4` rows).
   - `libzstd1`, `zstd` (`1.5.4+dfsg2-5` -> `1.5.4+dfsg2-5+deb12u1`): `CVE-2026-124851` (`2` rows).
   - `usr/local/bin/gosu` embedded Go `stdlib` `v1.24.6` (`25` High CVE rows across `20`+ CVEs: `CVE-2025-61726`, `CVE-2025-61729`, `CVE-2026-111943`, `CVE-2026-25679`, `CVE-2026-27145`, `CVE-2026-32280`, `CVE-2026-32281`, `CVE-2026-32283`, `CVE-2026-33811`, `CVE-2026-33814`, `CVE-2026-33818`, `CVE-2026-39820`, `CVE-2026-39821`, `CVE-2026-39822`, `CVE-2026-39836`, `CVE-2026-42499`, `CVE-2026-42504`, `CVE-2026-56853`, `CVE-2026-56858`, `CVE-2026-56859`, `CVE-2026-56860`, `CVE-2026-56862`, `CVE-2026-78667`, `CVE-2026-78669`, `CVE-2026-97031`) -> fixed in Go `1.25.x`/`1.26.x`/`1.27.x` (requires rebuilt upstream `gosu` in base image).
2. **Confirmed Affected / No Debian Bookworm Fix Available (`92` `affected` + `18` `fix_deferred` = `110` rows):**
   - `krb5` (`libgssapi-krb5-2`, `libk5crypto3`, `libkrb5-3`, `libkrb5support0` `1.20.1-2+deb12u5`): `13` CVEs (`52` rows).
   - `util-linux` / `bsdutils` / `mount` (`2.38.1-5+deb12u3`): `3` CVEs (`27` rows).
   - `libxml2` (`2.9.14+dfsg-1.3~deb12u6`): `6` CVEs (`6` rows).
   - `libsqlite3-0` (`3.40.1-2+deb12u2`): `5` CVEs (`5` rows).
   - `ncurses` (`6.4-4`): `CVE-2025-69720` (`4` rows).
   - `systemd` (`252.39-1~deb12u2`): `CVE-2026-16742` (`4` rows).
   - `perl` (`5.36.0-7+deb12u4`): `CVE-2026-9538` (`4` rows).
   - `libldap-2.5-0` (`CVE-2023-2953`), `gzip` (`CVE-2026-41992`), `libacl1` (`CVE-2026-54369`), `zlib1g` (`CVE-2026-85091`) (`1` row each).
- **Medium (`242`), Low (`200`), Unknown (`34`):** Retained without suppression in `trivy-postgres-image.json`.
