# PostgreSQL R6 Secret Exposure & Configuration Audit Plan (`R6-P`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — AWAITING APPROVAL (`SEC-AC43` / `SEC-F06`)**

1. **Close `SEC-AC43` (Compose Config Audit):** Because `trivy config` detected `0` supported IaC files in `infrastructure/compose/`, replace reliance on Trivy Compose scanning with an explicit structured PowerShell/YAML Compose security assertion suite (`docker compose config` schema check + assertions for `127.0.0.1` bind, `no-new-privileges`, `cap_drop`, `mem_limit`, `cpus`, `pids_limit`, `:ro` mounts, non-empty `healthcheck`).
2. **Secret Hygiene (`SEC-F06`):** Retain `.env*` `.gitignore` rules, child-process-only secret injection (`New-TrixieApiProcessEnvironment` pattern), automated bundle secret-scanning (`RealSecretMatches=0`), and pre-commit `gitleaks` gating before initial Git push.
