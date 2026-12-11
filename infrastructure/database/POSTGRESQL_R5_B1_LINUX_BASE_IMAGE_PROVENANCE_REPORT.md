# PostgreSQL R5-B1 Linux Base Image Provenance Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`  
**Proposed Base Image:** `node:24.22.3-bookworm-slim` (`linux/amd64`)  
**Status:** **PROVENANCE VERIFIED (METADATA ONLY — IMAGE NOT PULLED, SIGNATURES NOT CRYPTOGRAPHICALLY VERIFIED YET)**

---

## 1. Registry & OCI Index Metadata

Queried via read-only Docker Hub API (`hub.docker.com/v2`) and `docker buildx imagetools inspect` (no image layers pulled):

| Attribute | Observed Value |
| --- | --- |
| **Tag** | `node:24.22.3-bookworm-slim` (exists, `last_updated=2026-11-24T11:40:05.580329Z`) |
| **OCI Index Digest** | `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` |
| **Index Media Type** | `application/vnd.oci.image.index.v1+json` (`6` manifests: `3` architectures + `3` attestation manifests) |
| **`linux/amd64` Manifest Digest** | `sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1` |
| **Image Config Digest** | `sha256:bf02aa31cbbc82abe0aa534d4cb1be22ea108bd3afd9087dfac4deb691be30d0` (`6,714` bytes) |
| **Compressed Layer Download Size** | `81,065,126` bytes (~`77.31 MiB`) across `5` layers |

### `linux/amd64` Layer Breakdown
1. `sha256:b1dd3d113aab1041fd80cc61d9db7ffbc058f756bf46fc149a0d9aa8b85935f4` — `28,247,960` bytes (`debian:bookworm-slim` base)
2. `sha256:b65f2e54b23e6e93a5b5b30496f0d9f9ef198caf39941cc595b541429529510a` — `3,306` bytes
3. `sha256:fa47c2d97c6fdb85e2572639fde0d181a8589ee08e9973b3777a16d44ce98102` — `51,100,318` bytes (Node.js `24.22.3` runtime)
4. `sha256:1b1d337d4a7c3d77dd3d54dba0aabe499fa489272c2c691d86edb4026fda2a28` — `1,713,093` bytes (Yarn `1.22.22`)
5. `sha256:bfaf5d99692a2233104faf5422d4c6680b654354b3de52e668fbb4a8e4cb7668` — `449` bytes (`docker-entrypoint.sh`)

---

## 2. Official Docker Library Source & Upstream Provenance

- **Official Images Manifest:** `docker-library/official-images` (`library/node`)
- **Upstream Repository:** `nodejs/docker-node`
- **Immutable Git Commit:** `1274f3ee37d4d0e59d308ea25b83d9e21e4db862`
- **Directory:** `24/bookworm-slim` (`Dockerfile` verified at raw commit URL)
- **Equivalent Tags:** `24-bookworm-slim`, `24-slim`, `24.22-bookworm-slim`, `24.22-slim`, `24.22.3-bookworm-slim`, `24.22.3-slim`, `krypton-bookworm-slim`, `krypton-slim`
- **Supported Architectures:** `amd64`, `arm64v8`, `ppc64le`
- **Base Distribution:** `debian:bookworm-slim` (Debian 12 Bookworm), `ENV NODE_VERSION=24.22.3`
- **Non-root User Pre-created:** `node` (`uid=1000`, `gid=1000`)

---

## 3. Attestation, Tooling & Licensing

- **Signature / Attestation Evidence:** The OCI index includes `3` `attestation-manifest` entries (Docker Official Images provenance/SBOM attestations). **No cryptographic signature or attestation verification was executed in R5-B1** (must be verified post-acquisition if required, never assumed).
- **Node.js / npm / Corepack Availability:** Upstream `24/bookworm-slim/Dockerfile` installs `node` (`24.22.3`), `npm`, and `yarn` (`1.22.22`). **Corepack is not pre-installed** in this Node 24 image; therefore, the builder stage will install `pnpm@10.11.0` explicitly via `npm install -g pnpm@10.11.0` (while the final runtime stage requires **neither** `pnpm` nor `npm`, executing `node apps/api/dist/main.js` directly).
- **Licensing & Redistribution:** `nodejs/docker-node` packaging is `MIT`; Node.js runtime is `MIT` (with bundled dependencies); underlying `debian:bookworm-slim` packages carry Debian DFSG-compatible licenses (e.g., GPL/LGPL/MIT/BSD), which will be inventoried via Syft `v1.57.2` after image acquisition.
