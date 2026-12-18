/** Live: one public demo agreement end to end (test key stands in for JoyID, test node for the browser node). Uses one demo slot. */
import { readFileSync } from "node:fs";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient, verifyCredential, verifyReceiptLog, EXPLORER } from "@titlo/ckb";
const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
let fail = 0;
const check = (l: string, ok: boolean, x: unknown = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}`, x); };
async function call(m: string, p: string, tok?: string, body?: unknown): Promise<{ s: number; j: any }> {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json() };
}
const must = async (...a: Parameters<typeof call>) => { const r = await call(...a); if (r.s >= 400) throw new Error(`${a[0]} ${a[1].replace(/0x\w{60,}/, "…")} -> ${r.s} ${JSON.stringify(r.j)}`); return r.j; };
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 180_000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await new Promise((r) => setTimeout(r, 2000)); }
}
const client = testnetClient();
const key = new ccc.SignerCkbPrivateKey(client, readFileSync("/opt/titlo/secrets/test-buyer-ckb.key", "utf8").trim());
const address = await key.getRecommendedAddress();
const lock = (await key.getRecommendedAddressObj()).script;
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);

const d = await must("POST", "/demo/agreements", undefined, { asset: process.env.DEMO_ASSET ?? "bike" });
const A = `/agreements/${d.id}`, T = d.buyer_token as string;
log(`demo agreement ${d.id}`);
const sig = await key.signMessage((await must("GET", `${A}/acceptance-message`)).message);
const body = { address, signature: sig.signature, identity: sig.identity, sign_type: sig.signType };
const acc = await Promise.all([1, 2].map(() => call("POST", `${A}/accept`, T, body)));
check("2 parallel accepts: one recorded, one refused", acc.map((r) => r.s).sort().join() === "201,400", acc.map((r) => r.s));
const f = await Promise.all([1, 2, 3].map(() => call("POST", `${A}/node-funding`, T, { address })));
check("3 parallel funding requests: one tx", f.every((r) => r.s === 201) && new Set(f.map((r) => r.j.txHash)).size === 1, EXPLORER + f[0]!.j.txHash);
const ten: number[] = []; for (let i = 0; i < 3; i++) ten.push((await call("POST", `${A}/attempts`, T, { amount: "10000", method: "cash" })).s);
check("third refused-payment record refused", ten.join() === "201,201,422", ten);
const pay = async (units: number) => {
  const inv = await must("POST", `${A}/invoices`, T, { units });
  const p = await fiber.sendPayment({ invoice: inv.invoice, timeout: "0x78", max_fee_amount: "0x1f4" } as never);
  const r = await until("payment", async () => { const x = await fiber.getPayment(p.payment_hash); return x.status === "Success" || x.status === "Failed" ? x : null; });
  if (r.status !== "Success") throw new Error("payment failed");
  await until("credited", async () => (await must("GET", `${A}/status`)).units_credited >= inv.link_index);
};
await pay(3);
const ag = await must("GET", A, T);
const c = (await must("GET", `${A}/credential`, T)).credential;
const half = ag.assetType === "solar"; // 400 of 800 paid: enough at 1/2 (solar), not at 3/5 (motorbike)
check(`3 days paid in tNGN (50%): ${half ? "Protected" : "not yet Protected"}, signed credential unlocks`, ag.status.protected === half && ag.status.threshold === (half ? "1/2" : "3/5") && (await verifyCredential(c, ag.lenderCkbPubkey, d.id)).ok && c.access_until > Date.now(), `credited ${c.units_credited}/7`);
await pay(4);
const t = await until("title released", async () => { const x = (await must("GET", `${A}/onchain`)).title; return x?.release_tx ? x : null; }, 300_000);
const tx = await until("release tx", async () => client.getTransaction(t.release_tx));
check("all 7 days paid: title and deposit released to the buyer", tx.transaction.outputs.slice(0, 2).every((o) => o.lock.eq(lock)), EXPLORER + t.release_tx);
const rc = await must("GET", `${A}/receipts`, T);
const lv = await verifyReceiptLog(rc.log, ag.lenderCkbPubkey, d.id, rc.log_head);
check("signed receipt log verifies: deposit, 2 attempts, 2 payments", lv.ok && lv.units === 7 && rc.log.length === 5, rc.log.map((e: { type: string }) => e.type).join(","));
if (ag.assetType === "solar") {
  const codes = (await must("GET", `${A}/solar`, T)).codes as { code: string; kind: string; days: number }[];
  const res = []; for (const c of [...codes, codes[0]!]) res.push((await must("POST", `${A}/solar/code`, T, { code: c.code })));
  check("OpenPAYGO codes: 3 days, 4 days, unlock for good; replay refused", codes.map((c) => `${c.kind}:${c.days}`).join() === "add_days:3,add_days:4,unlock_forever:0" && res.map((r) => r.ok).join() === "true,true,true,false" && res[2].device.permanent);
}
log(fail ? `DEMO FLOW: FAIL (${fail})` : "DEMO FLOW: PASS");
process.exit(fail ? 1 : 0);
