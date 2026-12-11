# PostgreSQL Main Fingerprint Reconciliation Report (`R2-R1-B`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`PASS (6/6 EXACT MATCH — DATABASE STATE UNCHANGED)`**

---

## 1. Exact Reproduction Results (`steps/1394`)

| Fingerprint | Historical Methodology (`step 739` / `task-1121` / `task-1205`) | `task-1378` Methodology | Reproduced Match? |
| :--- | :--- | :--- | :--- |
| **`RoleCredFP`** | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | `10728fc2809d5270e46d5eb89e9ceed8fe4e0cad6f61ac28c4ce3fb681c8bc4f` | **6/6 EXACT MATCH** |
| **`SchemaFP`** | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | `509e0278effee470f34d983094e2af14ec0d6d8db5bd619f65d9834a1ef4abc9` | **6/6 EXACT MATCH** |
| **`AclFP`** | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | `abca0d2d8446c09d26c236865e48bddb4bef52db4fd6a107209034fc12f9a16e` | **6/6 EXACT MATCH** |

---

## 2. Documented Methodology Differences (Why the Hashes Differed)

| Fingerprint | Historical Accepted Procedure | `task-1378` Procedure |
| :--- | :--- | :--- |
| **`RoleCredFP`** | In-DB `encode(sha256(convert_to(string_agg(rolname || ':' || rolpassword, ',' ORDER BY rolname), 'UTF8')), 'hex')` over `WHERE rolname IN ('cloud_app', 'cloud_migrator')` (full `rolpassword`, `,`-delimited, no `cloud_bootstrap`). | `psql -Atc` returning `rolname\|\|':'\|\|rolsuper\|\|':'\|\|rolcanlogin\|\|':'\|\|COALESCE(substring(rolpassword from 1 for 14),'NONE')` for `rolname NOT LIKE 'pg_%'`, joined with `\n` and hashed in PowerShell. |
| **`SchemaFP`** | In-DB `sha256` of `jsonb_build_object('roles', ..., 'schemas', ..., 'tables', ..., 'default_acl', ...)::text` for `cloud_bootstrap`/`cloud_app`/`cloud_migrator`, `public`/`cloud`, `cloud` tables, and `pg_default_acl`. | `psql -Atc` returning `nspname\|\|'.'\|\|relname\|\|':'\|\|relkind::text` for all non-system `pg_class` rows, joined with `\n` and hashed in PowerShell. |
| **`AclFP`** | In-DB `sha256` of `string_agg(nspname \|\| ':' \|\| COALESCE(nspacl::text,''), ',') \|\| '\|' \|\| COALESCE(string_agg(defaclobjtype::text \|\| ':' \|\| defaclacl::text, ','), '')` for `public`/`cloud` + `pg_default_acl`. | `psql -Atc` returning `nspname\|\|':'\|\|COALESCE(nspacl::text,'DEFAULT')` for all non-system `pg_namespace` rows, joined with `\n` and hashed in PowerShell. |

**Conclusion:** Both sets of fingerprints are deterministically reproduced from the exact same unchanged Main PostgreSQL database state.
