#!/usr/bin/env bash
set -euo pipefail

# Reproducible gVisor (runsc) installation & Docker runtime setup for Ubuntu Server 24.04 LTS.
# Do NOT run on Windows hosts. Requires root on Linux.
GVISOR_RELEASE="${GVISOR_RELEASE:-20250210.0}"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "ERROR: gVisor installation requires Linux (detected $(uname -s))." >&2
  exit 1
fi

ARCH="$(uname -m)"
case "${ARCH}" in
  x86_64|aarch64) ;;
  *)
    echo "ERROR: Unsupported architecture ${ARCH} (requires x86_64 or aarch64)." >&2
    exit 1
    ;;
esac

BASE_URL="https://storage.googleapis.com/gvisor/releases/release/${GVISOR_RELEASE}/${ARCH}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Downloading gVisor ${GVISOR_RELEASE} (${ARCH}) and SHA-512 checksums..."
curl -fsSL "${BASE_URL}/runsc" -o "${TMP_DIR}/runsc"
curl -fsSL "${BASE_URL}/runsc.sha512" -o "${TMP_DIR}/runsc.sha512"
curl -fsSL "${BASE_URL}/containerd-shim-runsc-v1" -o "${TMP_DIR}/containerd-shim-runsc-v1"
curl -fsSL "${BASE_URL}/containerd-shim-runsc-v1.sha512" -o "${TMP_DIR}/containerd-shim-runsc-v1.sha512"

(cd "${TMP_DIR}" && sha512sum -c runsc.sha512 && sha512sum -c containerd-shim-runsc-v1.sha512)

install -m 0755 "${TMP_DIR}/runsc" /usr/local/bin/runsc
install -m 0755 "${TMP_DIR}/containerd-shim-runsc-v1" /usr/local/bin/containerd-shim-runsc-v1

if command -v runsc >/dev/null; then
  runsc --version
fi

mkdir -p /etc/docker
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat <<'EOF' > /etc/docker/daemon.json
{
  "runtimes": {
    "runsc": {
      "path": "/usr/local/bin/runsc"
    }
  }
}
EOF
  systemctl reload docker || systemctl restart docker
fi

docker info --format '{{json .Runtimes}}'
echo "gVisor (${GVISOR_RELEASE}) configured. Run qualify-security.sh to exercise and qualify runsc."
