# PostgreSQL R3 Structured Compose Security Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R3-R1` | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Scope & Artifact Provenance

- **Candidate Compose File:** [compose.pg17-trixie-hardened-test.yaml](file:///d:/developer-cloud/infrastructure/compose/compose.pg17-trixie-hardened-test.yaml)
  - **SHA-256:** `76C68FF0155942DFAD41EA7CACF52A5430984B55857A22551D19BD0C9DAD58FF`
- **Hardening Test Harness:** [test-pg17-trixie-hardening.ps1](file:///d:/developer-cloud/infrastructure/database/scripts/test-pg17-trixie-hardening.ps1)
  - **SHA-256:** `1CA7187E27776B4C93B3D7DFE9AE0802CE13B716ABB154F1850FEAC15A79B158`
  - **PowerShell Parser Check:** `AST_Errors=0 | Tokens=1266`

## 2. Hardened Compose Controls Verified

| Control Area | Configured Value | Runtime Observation | Result |
| --- | --- | --- | --- |
| Linux Capabilities | `cap_drop: [ALL]`, `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]` | `CapEff=0` on `postgres` worker (`Uid=999`, `Gid=999`) | `PASS` |
| Root Filesystem | `read_only: true` | Rootfs read-only; writable paths restricted to `tmpfs` & data volume | `PASS` |
| Ephemeral Mounts | `tmpfs` on `/var/run/postgresql` and `/tmp` | Socket & temp operations succeeded | `PASS` |
| Process Limit | `pids_limit: 100` | Peak observed `10` PIDs; `7` PIDs after verified restore | `PASS` |
| Memory / Health | `1 GiB` limit | `18.36–47.39 MiB`, `OOMKilled=false`, `RestartCount=0`, `Health=healthy` | `PASS` |

## 3. Conclusion

The structured Compose hardening configuration is verified offline and in an isolated `postgres:17.12-trixie` lifecycle without modifying Main PostgreSQL or production source files.
