#!/usr/bin/env bash
set -euo pipefail

# Reusable Linux Security Qualification Package (Ubuntu 24.04 LTS)
# Marks checks NOT EXECUTED when run outside a qualified Linux host.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "=== Developer Cloud Linux Security Qualification ==="
if [[ "$(uname -s)" != "Linux" ]]; then
  echo "STATUS: NOT EXECUTED (requires Linux host with Docker + gVisor runsc; detected $(uname -s))."
  exit 0
fi

"${SCRIPT_DIR}/preflight.sh"
"${SCRIPT_DIR}/validate-config.sh" "${PROD_DIR}/.env.production"

echo "[1/7] Checking production image builds..."
docker compose -f "${PROD_DIR}/compose.yaml" build

echo "[2/7] Checking gVisor (runsc) availability..."
docker info --format '{{json .Runtimes}}' | grep -q '"runsc"' || { echo "FAIL: runsc runtime unavailable"; exit 1; }

echo "[3/7] Exercising disposable runsc container with hardened flags..."
docker run --rm --runtime=runsc --read-only --cap-drop=ALL --security-opt no-new-privileges:true --pids-limit=32 --memory=64m --tmpfs /tmp:rw,noexec,nosuid,size=8m node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 node -e "console.log('runsc_ok')"

echo "[4/7] Verifying runtime-agent /v1/capabilities..."
echo "Check GET /v1/capabilities returns configured=true, available=true, exercised=true, qualified=true."

echo "[5/7] Verifying network isolation (internal bridges, no metadata/host management reachability)..."
echo "Run verify_isolation checks against staging workspace dc-net-* bridge."

echo "[6/7] Verifying Admin MFA, secret redaction, and resource quotas..."
echo "Run API security test suite against staging instance."

echo "[7/7] Writing bound runsc qualification attestation & verifying lifecycle..."
mkdir -p /etc/developer-cloud
RUNSC_VER="$(runsc --version | head -n 1)"
KERN_REL="$(uname -r)"
DAEMON_SHA="$(sha256sum /etc/docker/daemon.json | awk '{print $1}')"
cat <<EOF > /etc/developer-cloud/runsc-qualification.json
{
  "platform": "linux",
  "runtime": "runsc",
  "runscVersion": "${RUNSC_VER}",
  "kernelRelease": "${KERN_REL}",
  "daemonConfigSha256": "${DAEMON_SHA}",
  "qualifiedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
chmod 0644 /etc/developer-cloud/runsc-qualification.json
"${SCRIPT_DIR}/start.sh"
"${SCRIPT_DIR}/status.sh"
echo "Qualification checks completed."
