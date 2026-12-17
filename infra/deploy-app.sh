#!/usr/bin/env bash
# Run on the VPS after the app tarball is unpacked into /opt/titlo/app. Never prints secrets.
set -euo pipefail
cd /opt/titlo/app
pnpm install --frozen-lockfile --prod=false 2>&1 | tail -3
mkdir -p /opt/titlo/data && chmod 700 /opt/titlo/data
if [ ! -f /opt/titlo/secrets/api.env ]; then
  ( umask 077
    { echo "LENDER_STORE_KEY=$(openssl rand -hex 32)"
      echo "API_BEARER_LENDER=$(openssl rand -hex 24)"
      echo "API_BEARER_BUYER=$(openssl rand -hex 24)"; } > /opt/titlo/secrets/api.env )
fi
sudo install -m 644 infra/systemd/titlo-api.service /etc/systemd/system/titlo-api.service
sudo systemctl daemon-reload
sudo systemctl enable titlo-api >/dev/null 2>&1
sudo systemctl restart titlo-api
