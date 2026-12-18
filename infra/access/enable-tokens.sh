#!/usr/bin/env bash
# Turns on access tokens for the hub, lender and buyer nodes and checks them. If the check fails, it turns them off again.
# The API must already send tokens (node-tokens.env): a node without a key ignores them, so deploy first.
set -uo pipefail
S=/opt/titlo/secrets; N="hub lender buyer"
for n in $N; do sudo mkdir -p /etc/systemd/system/titlo-fnn@$n.service.d
  printf '[Service]\nEnvironmentFile=%s/rpc-%s.env\n' $S $n | sudo tee /etc/systemd/system/titlo-fnn@$n.service.d/token.conf >/dev/null; done
sudo systemctl daemon-reload; sudo systemctl restart titlo-fnn@hub titlo-fnn@lender titlo-fnn@buyer
ok=0; for i in $(seq 12); do sleep 4; node "$(dirname "$0")/check-tokens.mjs" $S > /tmp/titlo-tokens.txt 2>&1 && ok=1 && break; done
cat /tmp/titlo-tokens.txt
if [ $ok = 0 ]; then echo "ROLLING BACK"; for n in $N; do sudo rm -f /etc/systemd/system/titlo-fnn@$n.service.d/token.conf; done
  sudo systemctl daemon-reload; sudo systemctl restart titlo-fnn@hub titlo-fnn@lender titlo-fnn@buyer; exit 1; fi
