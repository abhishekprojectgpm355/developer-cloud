# PostgreSQL Image Upgrade Isolated Validation Plan (`R2-P5`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — NOT EXECUTED (AWAITING R2 APPROVAL)**

---

## 1. Pre-Upgrade Candidate Acquisition & Scanning (Isolated)

1. **Approval & Digest Pinning:** Obtain explicit approval to pull candidate `postgres:17.12-trixie@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9` (`linux/amd64` `sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7`).
2. **Candidate Scan & SBOM:** Run Trivy `v0.76.2` (`--image-src docker --offline-scan`) and Syft `v1.57.2` against the pulled candidate digest; compare Critical/High CVEs and `/usr/share/doc/*/copyright` against `17.12-bookworm`.

## 2. Isolated Disposable Container Validation

- **Proposed Disposable Identity:**
  - Project: `developer-cloud-pg17-trixie-test`
  - Container: `developer-cloud-pg17-trixie-test-postgres-1`
  - Volume: `developer-cloud-pg17-trixie-test_postgres_data`
  - Dedicated isolated network, independent credentials, and separately approved host port.
- **Strict Isolation:** Ownership manifest + unique run ID, exact image digest, **no** Main volume mounts, **no** Main `.env` reuse, checksums enabled on fresh cluster.
- **Test Gates:** PostgreSQL bootstrap (`Initialize` + `Verify`), `scram-sha-256` HBA & role isolation (`8/8`), Prisma regression, `@cloud/api` `/health/ready`, persistence restart, `glibc`/`ICU` collation compatibility (`pg_collation_actual_version`), and ownership-verified cleanup.

## 3. Mandatory Main Upgrade & Rollback Prerequisites

- **Before Any Main Upgrade:** Verified `pg_dumpall` / logical backup, successful isolated restore drill onto candidate image, compatibility evidence, and explicit owner approval.
- **Rollback Strategy:** Do **not** assume reverting an image digest alone is safe if `PGDATA` or `glibc` collation metadata changed; maintain logical backup + pre-upgrade volume snapshot for deterministic rollback.
