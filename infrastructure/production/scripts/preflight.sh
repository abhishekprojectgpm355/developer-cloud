#!/usr/bin/env bash
set -euo pipefail

echo "=== Developer Cloud Production Preflight (Ubuntu 24.04 LTS) ==="
if [[ "$(uname -s)" != "Linux" ]]; then
  echo "ERROR: Production runtime requires Linux (detected $(uname -s))." >&2
  exit 1
fi

command -v docker >/dev/null || { echo "ERROR: docker is required." >&2; exit 1; }
docker compose version >/dev/null || { echo "ERROR: docker compose plugin is required." >&2; exit 1; }

MEM_KB="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
MEM_GB="$((MEM_KB / 1024 / 1024))"
echo "Host RAM: ${MEM_GB} GiB"
if [[ "${MEM_GB}" -lt 15 ]]; then
  echo "WARNING: Recommended minimum RAM is 16 GiB (detected ${MEM_GB} GiB)." >&2
fi

if docker info --format '{{json .Runtimes}}' | grep -q '"runsc"'; then
  echo "gVisor (runsc) runtime: AVAILABLE"
else
  echo "WARNING: gVisor (runsc) not detected; untrusted public workloads must remain disabled (REQUIRE_GVISOR=true)." >&2
fi

echo "Preflight checks completed."
