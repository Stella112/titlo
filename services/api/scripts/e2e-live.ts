/**
 * Phase 3 gate: API end-to-end against live testnet nodes.
 * buyer-test node (127.0.0.1:8247) plays the buyer's wallet; the API drives the lender node.
 * Env: API_URL, API_BEARER_LENDER, API_BEARER_BUYER, BUYER_RPC_URL.
 */
import { FiberClient, channelStateName } from "@titlo/fiber";
import { ccc, verifyCredential, verifyReceiptLog } from "@titlo/ckb";
import { sha256, unmaskPreimage, verifyLink, type Hex32 } from "@titlo/core";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!;
const B = process.env.API_BEARER_BUYER!;
const buyer = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const CKB = 100_000_000n;
const t = () => new Date().toISOString().slice(11, 19);
const log = (...a: unknown[]) => console.log(t(), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label: string, ok: boolean, extra = "") => { if (!ok) failures++; log(`${ok ? "PASS" : "FAIL"} ${label}${extra ? " " + extra : ""}`); };

async function api(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(j)}`);
  return j as any;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 120_000): Promise<T> {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(1500); }
}
async function buyerBalance(hubPubkey: string) {
  const { channels } = await buyer.listChannels({ pubkey: hubPubkey });
  // CKB channel only (since Phase 9 the buyer-test node also has a tNGN channel to the hub).
  const c = channels.find((x) => channelStateName(x.state) === "ChannelReady" && !(x as any).funding_udt_type_script)!;
  return { local: BigInt(c.local_balance), offered: BigInt(c.offered_tlc_balance) };
}
async function pay(invoice: string) {
  return buyer.sendPayment({ invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
}

const me = await buyer.nodeInfo();
const l = me.default_funding_lock_script;
const buyerLockHash = ccc.Script.from({ codeHash: l.code_hash, hashType: l.hash_type as ccc.HashTypeLike, args: l.args }).hash();
const hubPubkey = (await buyer.listChannels({})).channels.find((c) => channelStateName(c.state) === "ChannelReady" && !(c as any).funding_udt_type_script)!.pubkey;

// 0. unauthorised + validation errors use the envelope
{
  const r = await fetch(API + "/agreements", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const j: any = await r.json();
  check("auth: POST /agreements without lender token -> 401 not_authorised", r.status === 401 && j.error?.code === "not_authorised");
}

// 1. lender creates agreement: N=10 units of 1 CKB, deposit 2 CKB, HP price 12 CKB
const ag = await api("POST", "/agreements", L, {
  asset_type: "bike", asset_description: "Test e-bike (testnet demo)", n: 10, cooling_off_days: 0,
  unit_price: String(CKB), cash_price: String(10n * CKB), hp_price: String(12n * CKB), deposit: String(2n * CKB),
  buyer_pubkey: me.pubkey, buyer_lock_hash: buyerLockHash,
});
check("agreement created, seed not exposed, chain v2", !!ag.id && !("seedEnc" in ag) && ag.chainVersion === 2, `id=${ag.id} x0=${ag.x0}`);

// Review pt 1: an UNPAID invoice's public payment hash must not prove or advance anything.
const unpaid = await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 2 });
let leaks = 0;
for (let j = 0; j <= 10; j++) { const r = await api("POST", "/verify", undefined, { agreement_id: ag.id, link: unpaid.payment_hash, j }); if (r.valid) leaks++; }
const stU = await api("GET", `/agreements/${ag.id}/status`);
check("unpaid invoice's payment hash verifies at no index (0..N) and credits nothing", leaks === 0 && stU.units_credited === 0, `payment_hash=${unpaid.payment_hash}`);

// 2. pay 3 units
const unpaid3 = await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 3 });
const inv3 = await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 3 });
check("unpaid 3-unit invoice replaced by another 3-unit invoice with a new hash (nothing burned)", inv3.units === 3 && inv3.link_index === 3 && inv3.payment_hash !== unpaid3.payment_hash);
log(`invoice 3 units amount=${inv3.amount} payment_hash=${inv3.payment_hash} link_index=${inv3.link_index}`);
const p3 = await pay(inv3.invoice);
const done3 = await until("payment success", async () => { const p = await buyer.getPayment(p3.payment_hash); return p.status === "Success" ? p : p.status === "Failed" ? (() => { throw new Error(p.failed_error ?? "failed"); })() : null; });
const st3 = await until("api sees 3 units", async () => { const s = await api("GET", `/agreements/${ag.id}/status`); return s.units_paid === 3 ? s : null; });
check("3 units paid via Fiber, API status units_paid=3", st3.units_paid === 3, `buyer_preimage=${done3.payment_preimage} total_paid=${st3.total_paid}`);
const link3 = await unmaskPreimage(done3.payment_preimage as Hex32, ag.id, inv3.nonce);
const v = await api("POST", "/verify", undefined, { agreement_id: ag.id, link: link3, j: 3 });
const vRaw = await api("POST", "/verify", undefined, { agreement_id: ag.id, link: done3.payment_preimage, j: 3 });
const vBad = await api("POST", "/verify", undefined, { agreement_id: ag.id, link: link3, j: 2 });
check("buyer's unmasked preimage verifies against x0 as j=3; raw preimage and tampered index j=2 rejected", v.valid === true && vRaw.valid === false && vBad.valid === false);
check("payment hash = SHA256(preimage) and is not itself a chain link", (await sha256(done3.payment_preimage as Hex32)) === inv3.payment_hash.toLowerCase()
  && !(await verifyLink(inv3.payment_hash as Hex32, 2, ag.x0 as Hex32, { version: 2 })));
// Review pt 2/8: receipts are private, the device credential comes from the reconciled ledger.
const pub = await api("GET", `/agreements/${ag.id}`);
let recDenied = ""; try { await api("GET", `/agreements/${ag.id}/receipts`); } catch (e) { recDenied = (e as Error).message; }
check("public agreement view has no receipts/invoices/refunds; receipts route needs a token", pub.view === "public" && !("receipts" in pub) && !("invoices" in pub) && !("refunds" in pub) && /401|not_authorised|unauthor/i.test(recDenied), recDenied.slice(0, 60));
const cr3 = await api("GET", `/agreements/${ag.id}/credential`, B);
const cv3 = await verifyCredential(cr3.credential, ag.lenderCkbPubkey, ag.id);
check("lender-signed access credential issued after settlement: 3 units credited", cv3.ok && cr3.credential.units_credited === 3 && cr3.credential.access_until > Date.now() + 2.9 * 86_400_000, `seq=${cr3.credential.seq}`);

// 3. hold -> lender cancels -> held money returned to the buyer
const before = await buyerBalance(hubPubkey);
const hold = await api("POST", `/agreements/${ag.id}/invoices`, B, { kind: "hold", hold_seconds: 3600 });
log(`hold day=${hold.link_index} payment_hash=${hold.payment_hash} deadline=${hold.hold_deadline}`);
let holdLeak = 0;
for (let j = 0; j <= 10; j++) if ((await api("POST", "/verify", undefined, { agreement_id: ag.id, link: hold.payment_hash, j })).valid) holdLeak++;
check("hold uses an independent random payment hash (verifies at no index)", holdLeak === 0);
const ph = await pay(hold.invoice);
await until("hold received", async () => { const s = await api("GET", `/agreements/${ag.id}/status`); return s.holds_pending.length === 1 ? s : null; });
let blocked = "";
try { await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 1 }); } catch (e) { blocked = (e as Error).message; }
check("new invoice blocked while hold pending (hold_pending)", blocked.includes("hold_pending"));
const c = await api("POST", `/agreements/${ag.id}/holds/${hold.link_index}/cancel`, L);
const failed = await until("buyer payment failed", async () => { const p = await buyer.getPayment(ph.payment_hash); return p.status === "Failed" ? p : null; });
const after = await until("buyer balance restored", async () => { const b = await buyerBalance(hubPubkey); return b.offered === 0n ? b : null; });
const st4 = await api("GET", `/agreements/${ag.id}/status`);
check("hold cancelled via API -> buyer payment Failed and balance restored",
  c.state === "Cancelled" && failed.status === "Failed" && after.local === before.local,
  `(${failed.failed_error}) buyer local before=${before.local} after=${after.local}`);
check("cancelled random-hash hold burns no chain slot: min_units_next_invoice=1, credited still 3", st4.min_units_next_invoice === 1 && st4.units_credited === 3);

// Review pt 3: hold -> settle -> credited only after verified settlement; payer's preimage is random, not the link.
const hold2 = await api("POST", `/agreements/${ag.id}/invoices`, B, { kind: "hold", hold_seconds: 3600 });
const ph2 = await pay(hold2.invoice);
await until("hold 2 received", async () => { const s = await api("GET", `/agreements/${ag.id}/status`); return s.holds_pending.length === 1 ? s : null; });
const stH = await api("GET", `/agreements/${ag.id}/status`);
check("received (unsettled) hold credits nothing", stH.units_credited === 3);
await api("POST", `/agreements/${ag.id}/holds/${hold2.link_index}/settle`, L);
const done2 = await until("hold 2 settled for buyer", async () => { const p = await buyer.getPayment(ph2.payment_hash); return p.status === "Success" ? p : null; });
const st5 = await api("GET", `/agreements/${ag.id}/status`);
const rc = (await api("GET", `/agreements/${ag.id}/receipts`, B)).receipts.find((r: { paymentHash: string }) => r.paymentHash === hold2.payment_hash);
const cr4 = await api("GET", `/agreements/${ag.id}/credential`, B);
check("settled hold: 4 credited; payer preimage is random (not a link); link 4 delivered privately and verifies; new credential seq",
  st5.units_credited === 4 && rc && rc.paymentPreimage === done2.payment_preimage && rc.link !== done2.payment_preimage
  && (await verifyLink(rc.link, 4, ag.x0, { version: 2 })) && !(await verifyLink(done2.payment_preimage as Hex32, 4, ag.x0 as Hex32, { version: 2 }))
  && cr4.credential.seq > cr3.credential.seq && cr4.credential.units_credited === 4);

// 4. faulty-product return refunds 1 unit by keysend lender -> buyer
const b0 = (await buyerBalance(hubPubkey)).local;
const ret = await api("POST", `/agreements/${ag.id}/returns`, B, { reason: "faulty_product", refund_units: 1 });
const b1 = await until("buyer balance up", async () => { const b = (await buyerBalance(hubPubkey)).local; return b > b0 ? b : null; });
check("return processed: keysend refund reached buyer", ret.status === "refunded" && b1 - b0 === CKB,
  `refund_payment_hash=${ret.refundPaymentHash} amount=${ret.refundAmount} buyer +${b1 - b0}`);
let over = "";
try { await api("POST", `/agreements/${ag.id}/returns`, B, { reason: "faulty_product", refund_units: 9 }); } catch (e) { over = (e as Error).message; }
check("refund larger than paid is refused (limit_exceeded)", over.includes("limit_exceeded"));
// Review pt 2: a settled payment that is refunded must not stay credited.
const st6 = await api("GET", `/agreements/${ag.id}/status`);
const cr5 = await api("GET", `/agreements/${ag.id}/credential`, B);
const cv5 = await verifyCredential(cr5.credential, ag.lenderCkbPubkey, ag.id);
check("after the 1-unit refund: ledger paid 4, refunded 1, credited 3; new signed credential ends access now",
  st6.units_paid === 4 && st6.units_refunded === 1 && st6.units_credited === 3 && cv5.ok && cr5.credential.units_credited === 3
  && cr5.credential.seq > cr4.credential.seq && cr5.credential.access_until <= Date.now() && !cr5.credential.permanent);

// 5. tender recorded
const tender = await api("POST", `/agreements/${ag.id}/attempts`, B, { amount: String(CKB), method: "cash", note: "Lender agent refused cash instalment at shop (test)" });
const full = await api("GET", `/agreements/${ag.id}`, B);
check("refused payment attempt recorded and readable", full.tenders.length === 1 && full.tenders[0].recordHash === tender.recordHash, `tender_id=${tender.id} record_hash=${tender.recordHash}`);

const rcl = await api("GET", `/agreements/${ag.id}/receipts`, B);
const lv = await verifyReceiptLog(rcl.log, ag.lenderCkbPubkey, ag.id, rcl.log_head);
check("signed receipt log verifies and its units match the ledger", lv.ok && lv.units === (await api("GET", `/agreements/${ag.id}/status`)).units_credited, `${rcl.log.map((e: { type: string }) => e.type).join(",")} ${lv.reason ?? ""}`);
const fin = await api("GET", `/agreements/${ag.id}/status`);
log("FINAL STATUS", JSON.stringify(fin));
log(failures === 0 ? "E2E RESULT: PASS" : `E2E RESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
