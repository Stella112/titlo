/** Live: one instalment through Fiber's two public testnet relays instead of our hub (buyer -> relay 1 -> relay 2 -> lender). Needs ChannelReady channels to both (docs/build-log.md). */
import { unmaskPreimage, verifyLink, type Hex32 } from "@titlo/core"; import { FiberClient } from "@titlo/fiber";
const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1", L = process.env.API_BEARER_LENDER!, RPC = process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", T = process.env.BUYER_RPC_TOKEN;
const R1 = "02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71", R2 = "0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc";
const rpc = async (method: string, p: object) => { const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json", ...(T ? { authorization: `Bearer ${T}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [p] }) }); const j: any = await r.json(); if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`); return j.result; };
const api = async (m: string, p: string, tok?: string, b?: unknown) => { const r = await fetch(API + p, { method: m, headers: { ...(b ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); const j: any = await r.json(); if (!r.ok) throw new Error(`${m} ${p} ${r.status} ${JSON.stringify(j)}`); return j; };
let fail = 0; const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; console.log(new Date().toISOString().slice(11, 19), ok ? "PASS" : "FAIL", l, x); };
const buyer = new FiberClient(RPC, undefined, T), hub = await api("GET", "/hub"), C = 100_000_000n;
const ag = await api("POST", "/agreements", L, { asset_type: "solar", asset_description: "Public relay test kit", n: 4, cooling_off_days: 0, unit_price: String(C), cash_price: String(4n * C), hp_price: String(5n * C), deposit: String(C), buyer_pubkey: (await buyer.nodeInfo()).pubkey });
const inv = await api("POST", `/agreements/${ag.id}/invoices`, ag.buyer_token, { units: 1 });
const parsed: any = (await rpc("parse_invoice", { invoice: inv.invoice })).invoice, at = parsed.data.attrs, lender = at.find((x: any) => "payee_public_key" in x).payee_public_key, delta = at.map((x: any) => x.final_htlc_minimum_expiry_delta).find(Boolean);
const route = (await rpc("build_router", { amount: "0x" + BigInt(inv.amount).toString(16), hops_info: [R1, R2, lender].map((pubkey) => ({ pubkey, channel_outpoint: null })), ...(delta ? { final_tlc_expiry_delta: delta } : {}) })).router_hops;
// build_router (v0.10.1) adds 160 minutes a hop, but send_payment_with_router checks each channel's published tlc_expiry_delta: 4 hours on these.
for (let i = route.length - 2; i >= 0; i--) route[i].incoming_tlc_expiry = "0x" + (BigInt(route[i + 1].incoming_tlc_expiry) + 14_400_000n).toString(16);
if (process.env.DEBUG) console.log(JSON.stringify(at), JSON.stringify(route));
check("route is relay 1, relay 2, lender; our hub is not in it", route.map((h: any) => h.target).join() === [R1, R2, lender].join() && !route.some((h: any) => h.target === hub.hub_pubkey), `fee ${BigInt(route[0].amount_received) - BigInt(inv.amount)} shannons`);
const t0 = Date.now(), p = await rpc("send_payment_with_router", { invoice: inv.invoice, router: route }); let s: any;
do { await new Promise((r) => setTimeout(r, 500)); s = await rpc("get_payment", { payment_hash: p.payment_hash }); } while (s.status !== "Success" && s.status !== "Failed" && Date.now() - t0 < 45_000);
check("instalment paid through the public relays", s.status === "Success", `${Date.now() - t0} ms ${p.payment_hash} ${s.failed_error ?? ""}`);
if (s.status === "Success") {
  const x = await unmaskPreimage(s.payment_preimage as Hex32, ag.id, inv.nonce), view = await api("GET", `/agreements/${ag.id}`);
  check("the receipt checks against the agreement", await verifyLink(x, 1, view.x0, { n: 4, version: 2 }));
  let c = 0; for (let i = 0; i < 20 && !c; i++) { c = (await api("GET", `/agreements/${ag.id}/status`)).units_credited; if (!c) await new Promise((r) => setTimeout(r, 1000)); }
  check("one day credited", c === 1, ag.id);
}
console.log(fail ? "PUBLIC RELAYS: FAIL" : "PUBLIC RELAYS: PASS"); process.exit(fail ? 1 : 0);
