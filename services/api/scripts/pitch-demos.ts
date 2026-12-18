/**
 * The four protocol demos of C33 on live testnet nodes, with measured times (C17):
 *  1. an unpaid invoice cannot advance ownership   2. an expired invoice is retried with a new hash
 *  3. a conditional payment is cancelled and the money confirmed back   4. a substituted invoice is refused before payment
 * Env: API_URL, API_BEARER_LENDER, BUYER_RPC_URL. Buyer = Titlo's own test node. About 2 minutes.
 */
import { FiberClient, channelStateName } from "@titlo/fiber";
import { ccc, readRecord, testnetClient, verifyReceipt, type AgreementBody } from "@titlo/ckb";
import { invoiceProblems, unmaskPreimage, type Hex32, type ParsedInvoice } from "@titlo/core";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1", L = process.env.API_BEARER_LENDER!;
const buyer = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const CKB = 100_000_000n, client = testnetClient();
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " | " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown): Promise<any> {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`); return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 120_000, every = 100): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(every); }
}
const stats = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return `median ${s[Math.floor(s.length / 2)]} ms, min ${s[0]}, max ${s.at(-1)}, n=${s.length}`; };

const ready = async () => (await buyer.listChannels({})).channels.find((c) => channelStateName(c.state) === "ChannelReady" && !c.funding_udt_type_script)!;
const me = await buyer.nodeInfo(), l = me.default_funding_lock_script;
const ag = await api("POST", "/agreements", L, {
  asset_type: "bike", asset_description: "Protocol demos (testnet)", n: 30, cooling_off_days: 0, unit_price: String(CKB), cash_price: String(30n * CKB), hp_price: String(31n * CKB), deposit: String(CKB),
  buyer_pubkey: me.pubkey, buyer_lock_hash: ccc.Script.from({ codeHash: l.code_hash, hashType: l.hash_type as ccc.HashTypeLike, args: l.args }).hash(),
});
const A = `/agreements/${ag.id}`, T = ag.buyer_token as string;
log(`agreement ${ag.id}`);
const agTx = await until("agreement on CKB", async () => (await api("GET", A)).onchain.agreementTx as string | undefined, 180_000, 3000);
const rec = await until("agreement readable", async () => readRecord(client, agTx, ag.lenderCkbPubkey), 180_000, 3000);
const terms = rec.record as unknown as AgreementBody;
const parse = async (invoice: string) => (await (buyer as unknown as { call(m: string, p: unknown[]): Promise<{ invoice: ParsedInvoice }> }).call("parse_invoice", [{ invoice }])).invoice;
const problems = async (i: { invoice: string; units: number; nonce?: string; payment_hash?: string }) =>
  invoiceProblems(await parse(i.invoice), { agreementId: ag.id, lenderNodePubkey: terms.lender_node_pubkey, unitPrice: BigInt(terms.unit_price), units: i.units, udt: terms.udt_type_script ?? null, nonce: i.nonce, paymentHash: i.payment_hash });
const pay = (invoice: string) => buyer.sendPayment({ invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
const settled = (h: string) => until("payment", async () => { const p = await buyer.getPayment(h as Hex32); if (p.status === "Failed") throw new Error(p.failed_error ?? "failed"); return p.status === "Success" ? p : null; });

// Started first because it has to run out: a 60-second held payment nobody pays.
const ex = await api("POST", `${A}/invoices`, T, { kind: "hold", hold_seconds: 60 }), exAt = Date.now();
await until("expiry", async () => Date.now() - exAt > 63_000, 70_000, 1000);
let refused = ""; try { const p = await pay(ex.invoice); await settled(p.payment_hash); } catch (e) { refused = (e as Error).message; }
const again = await api("POST", `${A}/invoices`, T, { kind: "hold", hold_seconds: 3600 });
check("2. expired invoice cannot be paid; the retry has a new payment hash and the same day", !!refused && again.payment_hash !== ex.payment_hash && again.link_index === ex.link_index, refused.slice(0, 90));

// 1. unpaid invoice
const un = await api("POST", `${A}/invoices`, T, { units: 2 });
let leak = 0; for (let j = 0; j <= 30; j++) if ((await api("POST", "/verify", undefined, { agreement_id: ag.id, link: un.payment_hash, j })).valid) leak++;
check("1. unpaid invoice proves nothing at any of 31 positions and credits nothing", leak === 0 && (await api("GET", `${A}/status`)).units_credited === 0);

// 4. substituted invoice: same words, amount and days, but it pays the buyer's own node
check("4a. the lender's real invoice passes every check", (await problems(un)).length === 0, (await problems(un)).join("; "));
const real = await parse(un.invoice), words = String(real.data.attrs.find((x) => "description" in x)!.description);
const fake = await buyer.newInvoice({ amount: real.amount as Hex32, description: words, currency: "Fibt", payment_preimage: ("0x" + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex")) as Hex32, expiry: "0xe10", hash_algorithm: "sha256" } as never);
const why = await problems({ ...un, invoice: fake.invoice_address, payment_hash: undefined });
check("4b. a swapped invoice with the same words and amount is refused before payment", why.length === 1 && /someone other/.test(why[0]!), why.join("; "));

// Timed payments, each checked against CKB
const times: number[] = [], verify: number[] = []; let last = { j: 0, link: "" };
for (let i = 0; i < 10; i++) {
  const inv = await api("POST", `${A}/invoices`, T, { units: 1 });
  const t0 = performance.now(), p = await pay(inv.invoice), d = await settled(p.payment_hash); times.push(Math.round(performance.now() - t0));
  last = { j: inv.link_index, link: await unmaskPreimage(d.payment_preimage as Hex32, ag.id, inv.nonce) };
  await until("credited", async () => (await api("GET", `${A}/status`)).units_credited === inv.link_index);
}
for (let i = 0; i < 5; i++) { const t0 = performance.now(), v = await verifyReceipt(client, { agreementTx: agTx, link: last.link, j: last.j }); verify.push(Math.round(performance.now() - t0)); if (!v.receipt_valid) fail++; }
log(`MEASURED payment, two hops (buyer -> hub -> lender), sent to receipt in hand: ${stats(times)}`);
log(`MEASURED checking a receipt against CKB testnet: ${stats(verify)}`);

// 3. conditional cancellation, confirmed by the payer's own node
const back: number[] = [];
for (let i = 0; i < 5; i++) {
  const before = BigInt((await ready()).local_balance);
  const h = await api("POST", `${A}/invoices`, T, { kind: "hold", hold_seconds: 3600 }), p = await pay(h.invoice);
  await until("held", async () => (await api("GET", `${A}/status`)).holds_pending.length === 1);
  const t0 = performance.now(); await api("POST", `${A}/holds/${h.link_index}/cancel`, L);
  await until("Failed", async () => (await buyer.getPayment(p.payment_hash)).status === "Failed");
  await until("balance back", async () => { const c = await ready(); return BigInt(c.offered_tlc_balance) === 0n && BigInt(c.local_balance) === before; });
  back.push(Math.round(performance.now() - t0));
}
const st = await api("GET", `${A}/status`);
check("3. five held payments cancelled; payer's node shows Failed and the exact balance back; credit unchanged at 10", back.length === 5 && st.units_credited === 10);
log(`MEASURED cancel to money back on the payer's node: ${stats(back)}`);
const risk = await api("GET", "/lender/channel-risk", L);
check("lender's channel report lists open channels, room and expiry policy", risk.channels.length > 0 && risk.policy.payment_expiry_hours === 72, risk.channels.map((c: any) => `${c.currency}: held ${c.held_payments}, warnings ${c.warnings.length}`).join("; "));
log(fail ? `PITCH DEMOS: FAIL (${fail})` : "PITCH DEMOS: PASS");
process.exit(fail ? 1 : 0);
