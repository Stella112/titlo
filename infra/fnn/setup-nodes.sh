#!/usr/bin/env bash
# Run on the VPS as ubuntu. Idempotent: never overwrites existing keys or the password.
set -euo pipefail
R=/opt/titlo
install -m 755 "$R/dl/fnn" "$R/dl/fnn-cli" "$R/bin/"
"$R/bin/fnn" --version
mkdir -p "$R/secrets"; chmod 700 "$R/secrets"
if [ ! -f "$R/secrets/fnn.env" ]; then
  umask 077; printf 'FIBER_SECRET_KEY_PASSWORD=%s\n' "$(openssl rand -hex 32)" > "$R/secrets/fnn.env"
fi
declare -A P2P=([hub]=8228 [lender]=8238 [buyer]=8248)
declare -A RPC=([hub]=8227 [lender]=8237 [buyer]=8247)
for n in hub lender buyer; do
  d="$R/nodes/$n"; mkdir -p "$d/ckb"
  bash "$R/infra/fnn/gen-config.sh" "$R/dl/config/testnet/config.yml" "$n" "${P2P[$n]}" "${RPC[$n]}" > "$d/config.yml"
  if [ ! -f "$d/ckb/key" ]; then (umask 077; openssl rand -hex 32 > "$d/ckb/key"); fi
  chmod 600 "$d/ckb/key"
  echo "$n: $(grep -E '^  listening_addr|announce_listening_addr|announced_node_name|chain:' "$d/config.yml" | tr -s ' ' | tr '\n' ' ')"
done
rm -f "$R/dl/config/mainnet/config.yml"
