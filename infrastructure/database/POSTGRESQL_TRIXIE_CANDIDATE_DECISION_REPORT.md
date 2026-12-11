# PostgreSQL Trixie Candidate Decision Report (`R2-B6`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`  
**Recommendation:** **`R2 RUNTIME EVIDENCE CLOSURE COMPLETE — R3 REMEDIATION APPROVAL PENDING`** *(16/20 runtime PASS, 4/20 EVIDENCE GAP; 445 CVEs including 2 Critical & 99 High retained; not approved for Main upgrade or production)*

- **Rationale:**
  - Reduces total CVEs `621 -> 445` (`-28.3%`), Debian Criticals `3 -> 1`, and High rows `141 -> 99`, while preserving official `docker.io/library/postgres` provenance, `PostgreSQL 17.12`, and Debian `glibc` lineage.
  - **Open Risks Requiring Isolated Validation & Disposition:**
    1. `glibc 2.36 -> 2.41` and `ICU 72 -> 76` collation/index compatibility.
    2. `18` newly introduced Trixie CVEs (`5` High in `openssl 3.5.9`, `gnupg`, `util-linux`, `libxml2`).
    3. Unchanged `gosu 1.20` (`go1.24.6`) `61` CVEs (including Critical `CVE-2025-68121`).
    4. Unfixed Critical `CVE-2026-6653` (`libxml2`).
