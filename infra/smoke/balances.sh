#!/usr/bin/env bash
# On-chain CKB balance of each node's default funding lock (CKB testnet indexer RPC).
set -euo pipefail
CKB=${CKB_RPC_URL:-https://testnet.ckbapp.dev/}
for p in 8227 8237 8247; do
  info=$(curl -s -X POST -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}' 127.0.0.1:$p)
  name=$(echo "$info" | python3 -c 'import sys,json;print(json.load(sys.stdin)["result"]["node_name"])')
  lock=$(echo "$info" | python3 -c 'import sys,json;print(json.dumps(json.load(sys.stdin)["result"]["default_funding_lock_script"]))')
  cap=$(curl -s -X POST -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"get_cells_capacity\",\"params\":[{\"script\":$lock,\"script_type\":\"lock\"}]}" "$CKB" \
    | python3 -c 'import sys,json;r=json.load(sys.stdin)["result"];print(int(r["capacity"],16)/1e8 if r else 0)')
  echo "$name: $cap CKB"
done
