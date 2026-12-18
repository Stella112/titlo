// Minimal Fiber v0.10.1 JSON-RPC helper. Method/field names copied from
// crates/fiber-lib/src/rpc/README.md @ v0.10.1 (see docs/build-log.md, Phase 0).
import { createHash, randomBytes } from "node:crypto";

export const NODES = { hub: 8227, lender: 8237, buyer: 8247 };
export const CKB = 100_000_000n; // shannons per CKB

// Node access tokens (infra/access/make-keys.mjs, operator-*.token): RPC_TOKEN_HUB, RPC_TOKEN_LENDER, RPC_TOKEN_BUYER.
const auth = (n) => { const t = process.env[`RPC_TOKEN_${String(n).toUpperCase()}`]; return t ? { authorization: `Bearer ${t}` } : {}; };
let id = 0;
export async function rpc(node, method, params = {}) {
  const port = typeof node === "number" ? node : NODES[node];
  const res = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...auth(node) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: [params] }),
  });
  const j = await res.json();
  if (j.error) { const e = new Error(`${method}@${node}: ${j.error.message}`); e.rpc = j.error; throw e; }
  return j.result;
}
export async function rpcNoParams(node, method) {
  const res = await fetch(`http://127.0.0.1:${NODES[node]}`, {
    method: "POST", headers: { "content-type": "application/json", ...auth(node) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: [] }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`${method}@${node}: ${j.error.message}`);
  return j.result;
}
export const hex = (n) => "0x" + BigInt(n).toString(16);
export const big = (h) => BigInt(h);
export const sha256 = (hex32) => "0x" + createHash("sha256").update(Buffer.from(hex32.slice(2), "hex")).digest("hex");
export const rand32 = () => "0x" + randomBytes(32).toString("hex");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const stateName = (s) => (typeof s === "string" ? s : s?.state_name ?? JSON.stringify(s));
export async function waitFor(label, fn, { timeoutMs = 120_000, everyMs = 2_000 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(everyMs);
  }
}
export async function channelTo(node, pubkey) {
  const { channels } = await rpc(node, "list_channels", { pubkey });
  return channels.find((c) => stateName(c.state) === "ChannelReady");
}
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
