#!/usr/bin/env bash
# Generate a per-node fnn config from the v0.10.1 testnet template.
# Usage: gen-config.sh <template config.yml> <name> <p2p_port> <rpc_port> > config.yml
# Only listening addresses, announcement and node name are changed; everything else
# (chain: testnet, bootnodes, scripts, CKB testnet RPC, udt_whitelist) stays as shipped.
set -euo pipefail
tpl="$1"; name="$2"; p2p="$3"; rpc="$4"
grep -q '^  chain: testnet$' "$tpl" || { echo "template is not testnet" >&2; exit 1; }
sed \
  -e "s#^  listening_addr: \"/ip4/0.0.0.0/tcp/8228\"#  listening_addr: \"/ip4/127.0.0.1/tcp/${p2p}\"#" \
  -e "s#^  announce_listening_addr: true#  announce_listening_addr: false#" \
  -e "s#^  \# announced_node_name: \"my-fiber-node\"#  announced_node_name: \"titlo-${name}\"#" \
  -e "s#^  listening_addr: \"127.0.0.1:8227\"#  listening_addr: \"127.0.0.1:${rpc}\"#" \
  "$tpl"
