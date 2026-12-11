#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Server 24.04 LTS Operator & Host Provisioning Script
# Run on target Linux host as sudo-enabled operator (DO NOT run on Windows dev host).

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "ERROR: This script targets Ubuntu Server 24.04 LTS." >&2
  exit 1
fi

echo "[1/6] Installing baseline packages & chrony time sync..."
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg ufw fail2ban chrony restic apache2-utils jq

echo "[2/6] Enabling UFW firewall (SSH, HTTP, HTTPS only; internal ports closed)..."
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

echo "[3/6] Creating non-root operator & persistent storage directories..."
sudo useradd -m -s /bin/bash -G docker devcloud-ops || true
sudo mkdir -p /opt/developer-cloud/{secrets,backups,static-sites,db-backups}
sudo chown -R devcloud-ops:devcloud-ops /opt/developer-cloud
sudo chmod 700 /opt/developer-cloud/secrets /opt/developer-cloud/backups

echo "[4/6] Validating Docker Engine & gVisor (runsc) availability..."
docker --version
if command -v runsc >/dev/null 2>&1; then
  runsc --version
else
  echo "WARNING: gVisor runsc not installed. Keep untrusted workloads disabled until runsc is configured."
fi

echo "[5/6] Hardening reminders:"
echo "  - Disable SSH password auth & root login in /etc/ssh/sshd_config.d/99-hardening.conf"
echo "  - Generate /opt/developer-cloud/secrets/registry.htpasswd via htpasswd -Bbc"
echo "[6/6] Setup complete."
