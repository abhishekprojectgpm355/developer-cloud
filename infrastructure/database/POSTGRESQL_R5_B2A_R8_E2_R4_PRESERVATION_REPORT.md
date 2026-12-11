# PostgreSQL R5-B2A-R8-E2-R4 Preservation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R4`  
**Preflight UTC:** `2026-11-30T01:06:27Z`  
**Post-Execution Verification:** `PASS`

## 1. Before/After Preservation Comparison

- **Authoritative Bundles & Scripts (`PREFLIGHT_ALL_24_ARTIFACTS_OK` / `POST_PRESERVATION_ARTIFACTS_OK`):**
  - `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2_R3.txt`: `136,568` B, `A5E0C6C059B84982A0A49BF7EA365BA51D5BA01D6E7C4DDBBD245B24A18F2948`
  - `run-gate2-attestation-r8e2-r3.ps1`: `22,193` B, `2F1BE2E79AB04BD39BB9A7A3D4F6AAAE4EB2FCF39DB2357201D905BBC7D1CA61`
  - `test-r8e2-diagnostic-security-r3.ps1`: `12,779` B, `BF9376580DFE8B048B7254DB4F617B29FF0391A8F8542E55D5B943E0E57FC73B`
  - All 13 prior frozen scripts, `pnpm-lock.yaml` (dev & runtime), `OWNERSHIP_MANIFEST.txt`, `build-runtime-boundary.mjs`, `test-runtime-boundary.mjs`, `.env`, `pg_hba.conf`, and `postgresql.conf` remained unchanged.
- **Accepted Output Directory (`d:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations`):**
  - Pre-execution: `Exists=True | ItemCount=0`
  - Post-execution: `Exists=True | ItemCount=0`
- **Main Container (`developer-cloud-postgres-1`):**
  - Pre- & Post-execution: `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`, `StartedAt=2026-11-30T00:40:14.7489849Z`, `RestartCount=0`, `Health=healthy`.
- **Docker Inventory (Pre- & Post-execution):** `Containers=4 Volumes=4 Networks=4 Images=2`
- **Historical Database Fingerprints (Pre- & Post-execution Exact Match):**
  - `RoleCredFP`: `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e`
  - `SchemaFP`: `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac`
  - `AclFP`: `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530`
