#!/usr/bin/env bash
# Build the web app locally (the shared VPS has no swap) and ship web + api to /opt/titlo on the VPS.
# Usage: infra/deploy-from-dev.sh [ssh-target]   (needs the beam_vps key; testnet only)
set -euo pipefail
T=${1:-ubuntu@16.61.50.207}
SSH="ssh -i $HOME/.ssh/beam_vps -o BatchMode=yes -o IdentitiesOnly=yes $T"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
cd "$ROOT/apps/web"
node scripts/copy-fiber.mjs >/dev/null
npx next build >"$TMP/build.log" 2>&1 || { tail -30 "$TMP/build.log"; exit 1; }
rm -rf .next/standalone/apps/web/public .next/standalone/apps/web/.next/static
cp -r public .next/standalone/apps/web/public
mkdir -p .next/standalone/apps/web/.next && cp -r .next/static .next/standalone/apps/web/.next/static
(cd .next/standalone && tar -chzf "$TMP/web.tgz" --exclude='*sharp-win32*' .)
$SSH 'cat > /tmp/titlo-web.tgz' < "$TMP/web.tgz"
cd "$ROOT"
tar --exclude=node_modules -cz pnpm-lock.yaml package.json packages services/api services/mcp infra/systemd | $SSH 'set -e
cd /opt/titlo/app && tar xz && pnpm install --frozen-lockfile --filter "!@titlo/web" >/dev/null
rm -rf /opt/titlo/web.new && mkdir -p /opt/titlo/web.new && tar xzf /tmp/titlo-web.tgz -C /opt/titlo/web.new
rm -rf /opt/titlo/web.old; [ -d /opt/titlo/web ] && mv /opt/titlo/web /opt/titlo/web.old; mv /opt/titlo/web.new /opt/titlo/web
sudo cp infra/systemd/titlo-api.service infra/systemd/titlo-web.service infra/systemd/titlo-mcp.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable -q titlo-mcp; sudo systemctl restart titlo-api titlo-web titlo-mcp
sleep 8; systemctl is-active titlo-api titlo-web titlo-mcp'
rm -rf "$TMP"
