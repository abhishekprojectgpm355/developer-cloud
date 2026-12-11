# PostgreSQL Trixie Locale & Collation Compatibility Report (`R2-C10`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS (ISOLATED CANDIDATE); DIRECT `PGDATA` REUSE UNAPPROVED**

- **Metadata Comparison (`steps/1578`):**
  - **Main (`17-bookworm`):** `developer_cloud|UTF8|c|en_US.utf8|en_US.utf8|2.36|2.36`, extensions `plpgsql:1.0`.
  - **Candidate (`17.12-trixie`):** `developer_cloud|UTF8|c|en_US.utf8|en_US.utf8|2.41|2.41`, extensions `plpgsql:1.0`.
  - **ICU:** Bookworm `libicu72` (`72.1`) vs. Trixie `libicu76` (`76.1`).
- **Synthetic Multilingual Fixture (`cloud.__trixie_collation`):**
  - Tested ASCII, accented Latin (`café`), Unicode NFD (`cafe\u0301`), Hindi (`नमस्ते`), Gujarati (`નમસ્તે`), and numeric strings (`2`, `10`, `100`).
  - **Indexed (`enable_seqscan=off`) vs. Sequential (`enable_indexscan=off`) Order:** `10,100,2,apple,Apple,café,café,नमस्ते,નમસ્તે` (**100% identical**); `REINDEX TABLE` succeeded.
- **Policy:** Cross-distribution Bookworm-to-Trixie sorting equivalence is **not** claimed; direct `PGDATA` reuse across `glibc 2.36 -> 2.41` remains **unapproved** (logical dump/restore required for future Main upgrade).
