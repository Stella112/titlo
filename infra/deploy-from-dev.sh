#!/usr/bin/env bash
# Build the web app locally (the shared VPS has no swap) and ship web + api to /opt/titlo on the VPS.
# Usage: infra/deploy-from-dev.sh [ssh-target]   (needs the beam_vps key; testnet only)
# WEB_TGZ=<file> reuses a finished web build instead of building again.
# Survives a dropped connection: uploads go in small pieces with retries and a checksum, and the install runs detached.
set -euo pipefail
T=${1:-ubuntu@16.61.50.207}
SSH="ssh -i $HOME/.ssh/beam_vps -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=15 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 $T"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
ID=$(date -u +%Y%m%d%H%M%S)
R=/tmp/titlo-deploy-$ID
retry() { local n; for n in 1 2 3 4 5 6; do "$@" && return 0; sleep $((n * 2)); done; return 1; }

if [ -n "${WEB_TGZ:-}" ]; then cp "$WEB_TGZ" "$TMP/web.tgz"; else
  cd "$ROOT/apps/web"
  node scripts/copy-fiber.mjs >/dev/null
  npx next build >"$TMP/build.log" 2>&1 || { tail -30 "$TMP/build.log"; exit 1; }
  rm -rf .next/standalone/apps/web/public .next/standalone/apps/web/.next/static
  cp -r public .next/standalone/apps/web/public
  mkdir -p .next/standalone/apps/web/.next && cp -r .next/static .next/standalone/apps/web/.next/static
  (cd .next/standalone && tar -chzf "$TMP/web.tgz" --exclude='*sharp-win32*' .)
fi
cd "$ROOT"
tar --exclude=node_modules -czf "$TMP/app.tgz" pnpm-lock.yaml package.json packages services/api services/mcp infra/systemd

cat > "$TMP/apply.sh" <<'REMOTE'
set -e
cd /opt/titlo/app && tar xzf "$1/app.tgz" && pnpm install --frozen-lockfile --filter "!@titlo/web" >/dev/null
rm -rf /opt/titlo/web.new && mkdir -p /opt/titlo/web.new && tar xzf "$1/web.tgz" -C /opt/titlo/web.new
rm -rf /opt/titlo/web.old; [ -d /opt/titlo/web ] && mv /opt/titlo/web /opt/titlo/web.old; mv /opt/titlo/web.new /opt/titlo/web
sudo cp infra/systemd/titlo-api.service infra/systemd/titlo-web.service infra/systemd/titlo-mcp.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable -q titlo-mcp; sudo systemctl restart titlo-api titlo-web titlo-mcp
sleep 8; systemctl is-active titlo-api titlo-web titlo-mcp
REMOTE

mkdir "$TMP/parts" && cd "$TMP"
for f in web.tgz app.tgz apply.sh; do split -b 1M -d -a 3 "$f" "parts/$f."; done
sha256sum web.tgz app.tgz apply.sh | tr -d '*' | awk '{print $1"  "$2}' > sums
retry $SSH "mkdir -p -m 700 $R/parts"
put() { $SSH "cat > $R/parts/$1.part && [ \$(stat -c %s $R/parts/$1.part) = $(stat -c %s "parts/$1") ] && mv $R/parts/$1.part $R/parts/$1" < "parts/$1"; }
send() { retry put "$1" || { echo "upload failed: $1"; return 1; }; }
pids=(); for p in $(ls parts); do
  while [ "$(jobs -rp | wc -l)" -ge 4 ]; do sleep 0.2; done
  send "$p" & pids+=($!)
done
for x in "${pids[@]}"; do wait "$x"; done
sums() { $SSH "cat > $R/sums && cd $R && for f in web.tgz app.tgz apply.sh; do cat parts/\$f.* > \$f; done && sha256sum -c --quiet sums" < sums; }
retry sums
echo "uploaded and verified"
# mkdir makes the start happen once, even if the reply to it was lost and it is retried
retry $SSH "cd $R && { mkdir started 2>/dev/null || exit 0; }; setsid nohup bash -c 'bash $R/apply.sh $R > $R/log 2>&1; echo \$? > $R/exit' </dev/null >/dev/null 2>&1 &"
for _ in $(seq 60); do sleep 4; code=$($SSH "cat $R/exit 2>/dev/null" || true); [ -n "$code" ] && break; done
retry $SSH "cat $R/log" || true
[ "${code:-none}" = 0 ] || { echo "install failed or not finished (exit ${code:-unknown}); log: $R/log on the server"; exit 1; }
$SSH "rm -rf $R" || true
rm -rf "$TMP"
echo "deployed $ID"
