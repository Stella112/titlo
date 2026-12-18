// Read-only check that each node takes its token, refuses calls outside it, and refuses calls without one.
import { readFileSync } from "node:fs";
const S = process.argv[2] ?? "/opt/titlo/secrets", env = Object.fromEntries(readFileSync(`${S}/node-tokens.env`, "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
let bad = 0; const check = (l, ok, x = "") => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", l, x); };
const call = async (port, method, token, params = []) => { const r = await fetch(`http://127.0.0.1:${port}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); return r.json().catch(() => ({ error: { message: `HTTP ${r.status}` } })); };
const auth = (j) => /unauthor|token|permission|forbidden|auth/i.test(j.error?.message ?? "");
for (const [name, port, key, can, cannot] of [
  ["lender", 8237, "LENDER_RPC_TOKEN", "list_channels", "open_channel"], ["hub", 8227, "HUB_RPC_TOKEN", "list_channels", "send_payment"], ["buyer", 8247, "AGENT_RPC_TOKEN", "list_payments", "new_invoice"]]) {
  const p = can.startsWith("list") ? [{}] : [];
  const ok = await call(port, can, env[key], p), no = await call(port, cannot, env[key], [{}]), none = await call(port, can, null, p), other = await call(port, can, env[name === "hub" ? "LENDER_RPC_TOKEN" : "HUB_RPC_TOKEN"], p);
  check(`${name}: ${can} with its token`, !ok.error, ok.error?.message);
  check(`${name}: ${cannot} refused, outside its token`, auth(no), no.error?.message);
  check(`${name}: no token refused`, auth(none), none.error?.message);
  check(`${name}: another node's token refused`, auth(other), other.error?.message);
}
console.log(bad ? "NODE TOKENS: FAIL" : "NODE TOKENS: PASS"); process.exit(bad ? 1 : 0);
