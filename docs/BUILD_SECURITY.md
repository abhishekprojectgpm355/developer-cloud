# Developer Cloud — Build Security

## Implemented Build-Agent Hardening (`apps/build-agent/src/main.ts`)
- **Trusted Sources Only:** Arbitrary public Dockerfile builds remain disabled (`UNTRUSTED_BUILDS_ENABLED=false`). Only approved fixtures (`TRUSTED_FIXTURE`) or explicitly authorized owner packages (`OWNER_DOCKERFILE_PACKAGE` with `validateTrustedDockerfileContent`) are accepted.
- **Archive & Extraction Limits:** 10 MiB ZIP cap (`413`), path traversal (`..`, leading `/`, `\`) and symlink rejection (`extractAndValidateStaticZip`), context escape check (`path.resolve`).
- **Execution Isolation:** `docker build --network=none --memory=256m` (no outbound network during build), 120s build timeout + 60s push timeout, max concurrent build = 1 (`409` when busy), cancellation support, and 128 KiB bounded build log retention.
- **Immutable Artifacts:** Push to private registry (`127.0.0.1:5000` / internal `registry`) and verify SHA-256 `docker-content-digest` before recording `ContainerBuild` and `ContainerImageArtifact`.
