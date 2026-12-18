/**
 * Demo gaps (docs/product.md "When things go wrong"), live on testnet with the buyer-test node:
 *  A. Cooling-off window + faulty product: payments in the window are holds (they stack); the asset runs on lender-signed
 *     day passes; the buyer returns the product -> every hold is cancelled, all money returns; the deposit is released
 *     to the buyer by a lender + buyer co-signed titlo-lock tx (path b) and the title Spore goes back to the lender.
 *  B. Product fine: at the window end the held days are settled automatically in chain order -> receipts verify.
 * Env: API_URL, API_BEARER_LENDER, BUYER_RPC_URL.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { FiberClient, channelStateName } from "@titlo/fiber";
import { ccc, testnetClient, EXPLORER, verifyDayPass } from "@titlo/ckb";
import { findSpore } from "@ckb-ccc/spore";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!;
const KEYFILE = "/opt/titlo/secrets/test-buyer-ckb.key";
const CKB = 100_000_000n;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown) {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw Object.assign(new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`), { status: r.status, body: j }); return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 300_000, every = 2000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(every); }
}

const client = testnetClient();
if (!existsSync(KEYFILE)) writeFileSync(KEYFILE, "0x" + randomBytes(32).toString("hex"), { mode: 0o600 });
const buyerKey = new ccc.SignerCkbPrivateKey(client, readFileSync(KEYFILE, "utf8").trim());
const buyerAddr = await buyerKey.getRecommendedAddress();
const buyerLock = (await buyerKey.getRecommendedAddressObj()).script;
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const me = await fiber.nodeInfo();
const ckbChan = async () => {
  const c = ((await fiber.listChannels({})).channels as any[]).find((x) => channelStateName(x.state) === "ChannelReady" && !x.funding_udt_type_script);
  return { local: BigInt(c.local_balance), offered: BigInt(c.offered_tlc_balance) };
};
const payHeld = async (ag: any, tok: string, units: number) => {
  const inv = await api("POST", `/agreements/${ag.id}/invoices`, tok, { units });
  const p = await fiber.sendPayment({ invoice: inv.invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
  await until(`hold ${inv.link_index} received`, async () => (await api("GET", `/agreements/${ag.id}/status`)).holds_pending.some((h: any) => h.day === inv.link_index), 120_000, 1500);
  return { inv, hash: p.payment_hash as string };
};
const mk = (desc: string, days: number) => api("POST", "/agreements", L, {
  asset_type: "solar", asset_description: desc, n: 10, cooling_off_days: days, buyer_pubkey: me.pubkey,
  unit_price: String(CKB), cash_price: String(8n * CKB), hp_price: String(12n * CKB), deposit: String(2n * CKB),
});

// ---------- A: return inside the cooling-off window ----------
const A = await mk("Test solar kit, returned in cooling-off (testnet)", 7);
const tA = A.buyer_token as string;
const { message } = await api("GET", `/agreements/${A.id}/acceptance-message`);
const sig = await buyerKey.signMessage(message);
await api("POST", `/agreements/${A.id}/accept`, tA, { address: buyerAddr, signature: sig.signature, identity: sig.identity, sign_type: sig.signType });
log(`A ${A.id} accepted; waiting for title + deposit mint`);
const titleA = await until("title minted", async () => (await api("GET", `/agreements/${A.id}/onchain`)).title, 600_000, 5000);
log(`A title ${EXPLORER}${titleA.mint_tx}`);
const c0 = await ckbChan();
const h1 = await payHeld(A, tA, 1);
const h2 = await payHeld(A, tA, 3);
const stA = await api("GET", `/agreements/${A.id}/status`);
check("A: in cooling-off, both payments are holds and stack (1 day + 3 days)", h1.inv.cooling_off === true && h2.inv.kind === "hold" && stA.holds_pending.length === 2 && stA.units_paid === 0 && stA.cooling_off.active,
  `links ${h1.inv.link_index}, ${h2.inv.link_index}; window ends ${stA.cooling_off.ends_at}`);
const ps = (await api("GET", `/agreements/${A.id}/passes`, tA)).passes as any[];
const lenderPk = (await api("GET", `/agreements/${A.id}`)).lenderCkbPubkey;
const pv2 = await Promise.all(ps.map((p) => verifyDayPass(p.pass, lenderPk, A.id)));
check("A: a lender-signed day pass per held payment (asset runs while money is held)", ps.length === 2 && pv2.every((v) => v.ok) && ps.map((p) => p.pass.days).join("+") === "1+3", JSON.stringify(pv2.map((v) => v.ok)));
const ret = await api("POST", `/agreements/${A.id}/returns`, tA, { reason: "faulty_product" });
const f1 = await until("held payments failed", async () => { const a = await fiber.getPayment(h1.hash as any), b = await fiber.getPayment(h2.hash as any); return a.status === "Failed" && b.status === "Failed" ? [a, b] : null; }, 120_000, 1500);
const c1 = await until("balance restored", async () => { const b = await ckbChan(); return b.offered === 0n ? b : null; }, 120_000, 1500);
check("A: return in window cancels every hold; all money back to the buyer", ret.in_cooling_off === true && ret.holdsCancelled.length === 2 && f1.length === 2 && c1.local === c0.local, `channel ${c0.local} -> ${c1.local}`);
let blocked = ""; try { await api("POST", `/agreements/${A.id}/invoices`, tA, { units: 1 }); } catch (e: any) { blocked = e.body?.error?.message ?? ""; }
check("A: no further invoices after a return", blocked.includes("returned"));
const rel = await api("GET", `/agreements/${A.id}/return/release`, tA);
log(`A release tx built; buyer co-sign cell funded in ${EXPLORER}${rel.fund_tx}`);
// tamper: buyer redirects the deposit -> refused
const bad = ccc.Transaction.from(rel.tx); bad.outputs[1]!.capacity -= CKB;
let refused = ""; try { await api("POST", `/agreements/${A.id}/return/release`, tA, { tx: JSON.parse(bad.stringify()) }); } catch (e: any) { refused = e.body?.error?.message ?? ""; }
check("A: a release tx with changed outputs is refused", refused.includes("changed"));
const signed = await buyerKey.signTransaction(ccc.Transaction.from(rel.tx));
const sub = await api("POST", `/agreements/${A.id}/return/release`, tA, { tx: JSON.parse(signed.stringify()) });
log(`A RETURN RELEASE ${sub.explorer}`);
const rtx = await client.getTransaction(sub.tx_hash);
const dep = rtx!.transaction.outputs[1]!;
const s = await findSpore(client, titleA.spore_id);
const lenderLock = rtx!.transaction.outputs[2]!.lock;
check("A: deposit released to the buyer's lock; title Spore back to the lender (co-signed, path b)", dep.lock.eq(buyerLock) && dep.capacity === BigInt(titleA.deposit_shannons) && !!s && s.cell.cellOutput.lock.eq(lenderLock),
  `deposit ${Number(dep.capacity) / 1e8} CKB`);

// ---------- B: product fine, window ends -> held days settle ----------
const B = await mk("Test solar kit, kept after cooling-off (testnet)", 0.0025); // ~3.6 min window
const tB = B.buyer_token as string;
const g1 = await payHeld(B, tB, 1);
const g2 = await payHeld(B, tB, 2);
const stB = await api("GET", `/agreements/${B.id}/status`);
check("B: two held payments in the window", stB.holds_pending.length === 2 && stB.units_paid === 0, `ends ${stB.cooling_off.ends_at}`);
const fin = await until("window end auto-settle", async () => { const s = await api("GET", `/agreements/${B.id}/status`); return s.units_paid === 3 ? s : null; }, 420_000, 5000);
const r1 = await fiber.getPayment(g1.hash as any), r2 = await fiber.getPayment(g2.hash as any);
// v2: hold preimages are random (not links); the credited link 3 comes privately from the lender after reconciliation.
const recB = (await api("GET", `/agreements/${B.id}/receipts`, tB)).receipts as { j: number; link: string; paymentPreimage: string }[];
const l3 = recB.find((r) => r.j === 3)!;
const v = await api("POST", "/verify", undefined, { agreement_id: B.id, link: l3.link, j: 3 });
const vRand = await api("POST", "/verify", undefined, { agreement_id: B.id, link: r2.payment_preimage, j: 3 });
const credB = await api("GET", `/agreements/${B.id}/credential`, tB);
check("B: window end settles the held days in order; credited link 3 verifies; random hold preimage does not; credential credits 3",
  r1.status === "Success" && r2.status === "Success" && v.valid === true && vRand.valid === false && l3.paymentPreimage === r2.payment_preimage
  && credB.credential?.units_credited === 3 && fin.holds_pending.length === 0 && !fin.cooling_off.active,
  `receipts ${r1.payment_preimage?.slice(0, 18)}… ${r2.payment_preimage?.slice(0, 18)}…`);
const inv3 = await api("POST", `/agreements/${B.id}/invoices`, tB, { units: 1 });
check("B: after the window, payments are normal invoices again", inv3.kind === "normal" && !inv3.cooling_off);
console.log(fail === 0 ? "DEMO GAPS (cooling-off + return release): PASS" : `DEMO GAPS: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
