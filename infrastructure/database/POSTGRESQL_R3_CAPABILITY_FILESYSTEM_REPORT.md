# PostgreSQL R3 Capability & Filesystem Report (`R3-C` & `R3-G`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS**

- **Capabilities (`/proc/1/status`):** `Uid=999`, `Gid=999`, `CapInh=0000000000000000`, `CapPrm=0000000000000000`, `CapEff=0000000000000000`, `CapBnd=00000000000000cb` (`CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` for entrypoint only), `CapAmb=0000000000000000`, `NoNewPrivs=1`, `Seccomp=2`.
- **Read-Only Rootfs & Writable Paths:** `ReadonlyRootfs=True`; `PGDATA=/var/lib/postgresql/data` (`ext4` dedicated volume); `/tmp` (`tmpfs`, `65536k`, `rw,nosuid,nodev,noexec`); `/run/postgresql` (`tmpfs`, `65536k`, `rw,nosuid,nodev,noexec,mode=3777`).
- **Negative & Positive Write Assertions:** `touch /etc/__r3_ro_test` as `postgres` failed (`exit=1`, `Read-only file system`); `touch /tmp/__r3_tmp_ok` succeeded (`TMPFS_OK`).
