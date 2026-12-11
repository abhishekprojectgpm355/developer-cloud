# PostgreSQL R2 DNS & Registry Diagnostic Report (`R2-R1-C` / `R2-R1-E`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **DNS OK; `task-1403` Stopped at `R2-R1-F` (`exit 1`)**

---

## 1. Historical Failure Preserved (`task-1378`, `R2-A1`)

- **Command:** `Invoke-RestMethod -Uri 'https://hub.docker.com/v2/repositories/library/postgres/tags/17.12-trixie' -Headers @{ 'User-Agent' = 'PowerShell-Audit' }`
- **Exit Code:** `1`
- **Sanitized Output:** `Invoke-RestMethod : The remote name could not be resolved: 'hub.docker.com'`
- **Timestamp:** `2026-11-28T10:33:49Z`
- **Confirmation:** `R2-A0` preflight & `Main Verify 9/9` (`14.41s`) passed prior to failure; no candidate pull or automatic retry occurred.

## 2. Read-Only DNS & TCP 443 Diagnostics (`R2-R1-C`, `steps/1394`)

- **Host DNS Interface:** `WiFi` (`10.94.113.8`, unmodified)

| Hostname | Timestamp (UTC) | DNS Result | TCP 443 |
| :--- | :--- | :--- | :--- |
| `hub.docker.com` | `2026-11-28T10:39:07.1608751Z` | `OK` (`104.18.43.187, 172.64.144.69`) | `True` |
| `registry-1.docker.io` | `2026-11-28T10:39:09.1657350Z` | `OK` (`54.236.95.82, 54.144.31.81, 52.4.168.198, ...`) | `True` |
| `auth.docker.io` | `2026-11-28T10:39:09.6115663Z` | `OK` (`172.64.144.78, 104.18.43.178`) | `True` |
| `raw.githubusercontent.com` | `2026-11-28T10:39:09.9425611Z` | `OK` (`185.199.111.133, 185.199.108.133, 185.199.109.133, 185.199.110.133`) | `True` |

## 3. Controlled Provenance Retry & `task-1403` Stop (`R2-R1-E` / `R2-R1-F`)

- **Docker Hub REST API & GitHub Dockerfile (`PASS`):**
  - `17.12-trixie` (`Updated=2026-11-26T19:08:02.39112Z`), `IndexDigest=sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9`, `Amd64Digest=sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7` (`167,327,217` B).
  - `docker-library/postgres/master/17/trixie/Dockerfile`: `FROM debian:trixie-slim`, `ENV GOSU_VERSION 1.20`, `ENV PG_MAJOR 17`, `ENV PG_VERSION 17.12-1.pgdg13+1`.
- **Unexpected Failure (`task-1403`, `exit 1`, stopped before `docker pull`):**
  1. `docker manifest inspect --verbose ...` hit `Get "https://registry-1.docker.io/v2/library/postgres/blobs/sha256:4fe2e7b2...": net/http: TLS handshake timeout`.
  2. `R2-R1-F` PowerShell `awk` `$2` interpolation produced `Cannot convert value "MemAvailable:    3336768 kB" to type "System.Int32"`.
- **Smallest Corrective Action:** Approve re-running `R2-R1-F` (using `'awk ''/MemAvailable:/ {print $2}'' /proc/meminfo'` with `MemAvailable=3336768 kB` -> `3.18 GiB`) and `R2-A2` (`docker pull --platform linux/amd64 postgres:17.12-trixie@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9`) without `docker manifest inspect --verbose`.
