# PostgreSQL R3 Container Hardening Plan (`R3-P`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — AWAITING APPROVAL (NO COMPOSE CHANGES MADE)**

1. **Entrypoint & Capabilities:** `docker-entrypoint.sh` starts as root to fix `/var/lib/postgresql/data` & `/var/run/postgresql` ownership and drops via `gosu` to `uid=999(postgres) gid=999(postgres)`. Propose `cap_drop: [ALL]` + `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]` (test in isolated `Trixie` disposable lifecycle first).
2. **Read-Only Rootfs Feasibility:** Requires `read_only: true` with `tmpfs: [/var/run/postgresql:rw,noexec,nosuid,size=64m, /tmp:rw,noexec,nosuid,size=64m]` plus persistent volume `/var/lib/postgresql/data`.
3. **Process & Resource Limits:** Add `pids_limit: 100` alongside existing `mem_limit: 1g`, `cpus: 1.0`, `shm_size: 128mb`, `no-new-privileges:true`, `127.0.0.1:5432:5432`, `stop_grace_period: 60s`.
4. **Classification:**
   - **A (Safe for isolated validation):** `cap_drop`/`cap_add`, `read_only: true` + `tmpfs`, `pids_limit: 100`.
   - **B (Requires Main restart/recreation):** Applying Compose hardening to Main `developer-cloud-postgres-1`.
   - **C (Requires backup/restore first):** Bookworm -> Trixie OS upgrade (`glibc 2.36 -> 2.41`).
   - **D (Production-only):** TLS (`ssl = on`), narrowed HBA CIDRs (replacing `0.0.0.0/0` / `::/0`), external secret injection.
