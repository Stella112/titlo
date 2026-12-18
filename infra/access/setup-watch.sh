#!/usr/bin/env bash
# Server side: makes the access keys, a separate watchtower node and its gate. Does not touch the running nodes.
set -euo pipefail
T=/opt/titlo; cd $T/access
npm install --omit=dev --no-audit --no-fund >/dev/null
[ -f $T/secrets/node-tokens.env ] || node --experimental-wasm-modules --disable-warning=ExperimentalWarning make-keys.mjs $T/secrets
N=$T/nodes/watch
if [ ! -d $N ]; then
  mkdir -p $N/ckb && chmod 700 $N/ckb
  openssl rand -hex 32 | tr -d '\n' > $N/ckb/key && chmod 600 $N/ckb/key
  sed -e 's/8248/8258/; s/127.0.0.1:8247/127.0.0.1:8257/; s/titlo-buyer/titlo-watchtower/' $T/nodes/buyer/config.yml > $N/config.yml
  # Watchtower methods plus node info; nothing that can pay or open channels.
  sed -i '/listening_addr: "127.0.0.1:8257"/a\  enabled_modules: ["watchtower", "info"]' $N/config.yml
fi
sudo mkdir -p /etc/systemd/system/titlo-fnn@watch.service.d
printf '[Service]\nEnvironmentFile=/opt/titlo/secrets/rpc-watch.env\n' | sudo tee /etc/systemd/system/titlo-fnn@watch.service.d/token.conf >/dev/null
sudo cp titlo-watchgate.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now titlo-fnn@watch titlo-watchgate
sleep 12
systemctl is-active titlo-fnn@watch titlo-watchgate
set -a; . $T/secrets/watchgate.env; set +a
node check-watch.mjs
ps -o rss,cmd -C fnn | grep watch; free -m | sed -n 2p
