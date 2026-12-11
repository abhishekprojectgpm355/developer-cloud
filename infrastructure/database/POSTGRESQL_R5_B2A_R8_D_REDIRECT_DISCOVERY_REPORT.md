# PostgreSQL R5-B2A-R8-D Redirect Discovery Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-D: Controlled Redirect Hostname Discovery` | **Date (UTC):** `2026-11-29`  
**Status:** **`R5-B2A-R8-D CONTROLLED REDIRECT DISCOVERY COMPLETE — HOSTNAME APPROVAL PENDING`**

---

## 1. Immutable Image & Attestation Descriptors Reconfirmed (`task-2531`)

- **Image:** `docker.io/library/node:24.22.3-bookworm-slim` (`linux/amd64`)
- **OCI Index:** `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530`
- **Platform Manifest:** `sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1`
- **Config:** `sha256:bf02aa31cbbc82abe0aa534d4cb1be22ea108bd3afd9087dfac4deb691be30d0`
- **Attestation Manifest:** `sha256:bbd1de49c5bba4d1b1608a0f19503df0b26001ddf6854064ff1c56a1a40d14b9`
- **SLSA Descriptor:** `sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82` (`application/vnd.in-toto+json`, `26,356` B)
- **SPDX Descriptor:** `sha256:1634ed2d73df6d62ef6125c1a14eeadacd4af33d6e025111690bdef3b3faa5bb` (`application/vnd.in-toto+json`, `2,573,092` B)

---

## 2. Live Discovery Observation (`task-2531`, `exit 0`)

| Descriptor | Status | HTTP Status | Scheme | Normalized Hostname | Port | Has Query |
| --- | --- | --- | --- | --- | --- | --- |
| SLSA v0.2 (`sha256:d61feef3...`) | `REDIRECT_OBSERVED` | `307` | `https` | **`production.cloudfront.docker.com`** | `443` | `true` |
| SPDX (`sha256:1634ed2d...`) | `REDIRECT_OBSERVED` | `307` | `https` | **`production.cloudfront.docker.com`** | `443` | `true` |

- **Request Accounting:** `TokenReqs=1` | `RegistryDiscoveryReqs=2` | `CdnReqs=0` | `BodyReads=0`
- **Approval Status:** Observed hostname `production.cloudfront.docker.com` is **pending explicit reviewer approval** before R8-E allowlist population; production allowlist remains empty (`@()`).
