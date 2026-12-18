// Makes the Biscuit keys and the scoped tokens for our Fiber nodes. Run once on the server:
//   node --experimental-wasm-modules make-keys.mjs /opt/titlo/secrets
// It prints public keys and scopes only. The root private keys go in files no service loads.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { newKey, token } from "./lib.mjs";
const dir = process.argv[2], put = (f, s) => writeFileSync(`${dir}/${f}`, s, { mode: 0o600, flag: "wx" });
if (!dir || existsSync(`${dir}/node-tokens.env`)) { console.error("usage: make-keys.mjs <secrets dir> (stops if tokens exist)"); process.exit(1); }
// What each caller really uses. Nothing here may open or close channels except on the hub, which funds demo channels.
const scopes = {
  lender: ["LENDER_RPC_TOKEN", `read("node"); read("channels"); read("invoices"); write("invoices"); read("payments"); write("payments");`],
  hub: ["HUB_RPC_TOKEN", `read("node"); read("channels"); write("channels");`],
  buyer: ["AGENT_RPC_TOKEN", `read("invoices"); read("payments"); write("payments");`],
};
const lines = [], roots = [], pubs = [];
for (const [node, [env, rights]] of Object.entries(scopes)) {
  const k = newKey();
  roots.push(`${node}=${k.priv}`); pubs.push(`RPC_BISCUIT_PUBLIC_KEY_${node}=${k.pub}`); lines.push(`${env}=${token(k.priv, rights)}`);
  writeFileSync(`${dir}/rpc-${node}.env`, `RPC_BISCUIT_PUBLIC_KEY=${k.pub}\n`, { mode: 0o600 });
  // For the operator's own tests and repairs: all rights on this node, kept out of every service.
  put(`operator-${node}.token`, token(k.priv, ["node", "channels", "invoices", "payments", "peers", "graph"].map((x) => `read("${x}"); write("${x}");`).join(" ")));
  console.log(node, rights);
}
const w = newKey(), hmac = randomBytes(32).toString("hex");
writeFileSync(`${dir}/rpc-watch.env`, `RPC_BISCUIT_PUBLIC_KEY=${w.pub}\n`, { mode: 0o600 });
put("watchgate.env", `WATCH_BISCUIT_KEY=${w.priv}\nWATCH_SECRET=${hmac}\n`);
put("watch-api.env", `WATCH_SECRET=${hmac}\n`);
put("biscuit-root.keys", roots.join("\n") + "\n");
put("node-tokens.env", lines.join("\n") + "\n");
console.log(pubs.join("\n"));
