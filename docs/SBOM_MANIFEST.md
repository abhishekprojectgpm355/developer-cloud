# SBOM Manifest

- **Local Status:** `NOT EXECUTED` (`syft` binary not installed on Windows host).
- **Resolved Source Dependency Inventory:** Recorded via `pnpm-lock.yaml` / `node_modules/.pnpm` (`396` resolved packages) in `docs/SOFTWARE_LICENSE_INVENTORY.md`.
- **Linux Staging Commands (Ubuntu 24.04 LTS):**
  ```bash
  syft dir:/opt/developer-cloud -o spdx-json=sbom-source.spdx.json
  syft <registry>/devcloud-api@<digest> -o cyclonedx-json=sbom-api.cdx.json
  syft <registry>/devcloud-web@<digest> -o cyclonedx-json=sbom-web.cdx.json
  syft <registry>/devcloud-worker@<digest> -o cyclonedx-json=sbom-worker.cdx.json
  ```
