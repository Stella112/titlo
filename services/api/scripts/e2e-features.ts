/** Live: the newer features on one public demo agreement (test key stands in for JoyID). Uses one demo slot and real AI calls. */
import { readFileSync } from "node:fs";
import { FiberClient } from "@titlo/fiber";
import { ccc, EXPLORER, readRecord, testnetClient, verifyDayPass, verifyReceipt, verifyReceiptLog } from "@titlo/ckb";
import { sha256Bytes } from "@titlo/core";
const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
let fail = 0;
const check = (l: string, ok: boolean, x: unknown = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}`, x); };
async function call(m: string, p: string, tok?: string, body?: unknown, h: Record<string, string> = {}): Promise<{ s: number; j: any }> {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...h }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json() };
}
const must = async (...a: Parameters<typeof call>) => { const r = await call(...a); if (r.s >= 400) throw new Error(`${a[0]} ${a[1].replace(/0x\w{60,}/g, "…")} -> ${r.s} ${JSON.stringify(r.j)}`); return r.j; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 120_000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await wait(1500); }
}
const client = testnetClient();
const key = new ccc.SignerCkbPrivateKey(client, readFileSync("/opt/titlo/secrets/test-buyer-ckb.key", "utf8").trim());
const address = await key.getRecommendedAddress();
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);

const d = await must("POST", "/demo/agreements", undefined, { asset: "bike" });
const A = `/agreements/${d.id}`, B = d.buyer_token as string, L = d.lender_token as string;
log(`demo agreement ${d.id}`);
const sig = await key.signMessage((await must("GET", `${A}/acceptance-message`)).message);
await must("POST", `${A}/accept`, B, { address, signature: sig.signature, identity: sig.identity, sign_type: sig.signType });
await must("POST", `${A}/node`, B, { node_pubkey: (await fiber.nodeInfo()).pubkey });
const ag = await must("GET", A, B);

// Someone else pays
const inv = await must("POST", `${A}/invoices`, B, { units: 5 });
const t0 = Date.now(), ap = await must("POST", "/agent/pay", undefined, { payment_hash: inv.payment_hash });
const u = new URL(ap.receipt_url), v = await verifyReceipt(client, { agreementTx: u.searchParams.get("a")!, link: u.searchParams.get("x")!, j: Number(u.searchParams.get("j")) });
check("agent pays 5 days over Fiber; the receipt verifies against CKB", ap.state === "Paid" && v.receipt_valid && v.units_proven === 5, `${Date.now() - t0} ms`);
check("asking the agent again pays nothing twice", (await must("POST", "/agent/pay", undefined, { payment_hash: inv.payment_hash })).state === "Paid" && (await must("GET", `${A}/status`)).units_credited === 5);

// Conditional day: held, passed, given back
const h = await must("POST", `${A}/invoices`, B, { units: 1, kind: "hold" });
const p = await fiber.sendPayment({ invoice: h.invoice, timeout: "0x78", max_fee_amount: "0x1f4" } as never);
const ps = await until("held day pass", async () => { const x = (await must("GET", `${A}/passes`, B)).passes; return x.length ? x : null; });
check("held day: signed day pass, nothing credited yet", (await verifyDayPass(ps[0].pass, ag.lenderCkbPubkey, d.id)).ok && (await must("GET", `${A}/status`)).units_credited === 5);
await must("POST", `${A}/holds/${h.link_index}/cancel`, L, { reason: "bike in the workshop" });
const back = await until("refund", async () => { const x = await fiber.getPayment(p.payment_hash); return x.status === "Failed" ? x : null; });
check("demo lender gives the held day back; the payer's node reports it returned", back.status === "Failed");

// Grace
const g = await must("POST", `${A}/grace`, B, { days: 1, reason: "bad week" });
check("buyer cannot approve their own grace", (await call("POST", `${A}/grace/${g.request_id}/approve`, B)).s === 401);
await must("POST", `${A}/grace/${g.request_id}/approve`, L);
const gp = (await must("GET", `${A}/passes`, B)).grace[0];
check("lender approves: valid signed pass", gp.status === "approved" && (await verifyDayPass(gp.pass, ag.lenderCkbPubkey, d.id)).ok);

// Demo lender key stays in its lane
const all = (await must("GET", "/schemes/demo-riders/summary")).riders, mine = await must("GET", "/portfolio/export", L);
const other = process.env.OTHER_AGREEMENT;
check("demo lender sees one agreement only", mine.count === 1 && (await call("GET", "/lender/audit", L)).s === 401 && (!other || (await call("GET", `/agreements/${other}/receipts`, L)).s === 401), `scheme has ${all}`);
const k = { "idempotency-key": `e2e-${d.id.slice(2, 14)}` };
const rb = await Promise.all([1, 2].map(() => call("POST", `${A}/rebates`, L, { amount: "100", reason: "goodwill" }, k)));
log("rebate replies", rb.map((r) => `${r.s} ${r.j.error?.code ?? r.j.status ?? ""}`).join(", "));
check("the same rebate sent twice at once pays once", rb.every((r) => r.s === 201) && rb[0]!.j.paymentHash === rb[1]!.j.paymentHash);

// Rights pack, Protected record, dispute
const pr = await until("protected record", async () => (await must("GET", `${A}/onchain`)).protected_tx ?? (await must("GET", A)).onchain.protectedTx);
const rec = await readRecord(client, pr, ag.lenderCkbPubkey);
check("past 3/5: Protected record on CKB, signed", rec?.kind === "protected" && rec.sigValid, EXPLORER + pr);
const pack = await Promise.all(["en", "pcm", "yo", "ha"].map((language) => must("POST", `${A}/rights-pack`, B, { language })));
check("rights pack in 4 languages, same figures", pack.every((x) => x.protected && x.documents.length === 5 && x.documents[0].text.includes("600.00 tNGN")));
const dis = await must("POST", `${A}/disputes`, B, { reason: "Charged while the bike was in the workshop" });
const dr = await until("dispute record", async () => readRecord(client, dis.txHash, ag.lenderCkbPubkey));
const digest = "0x" + Buffer.from(await sha256Bytes(new TextEncoder().encode(dis.canonical))).toString("hex");
check("dispute on CKB holds only the hash of the buyer's words", dr.kind === "dispute" && dr.sigValid && (dr.record as unknown as { record_hash: string }).record_hash === digest && !JSON.stringify(dr.record).includes("workshop"), EXPLORER + dis.txHash);

// Sharing
const s1 = await must("POST", `${A}/share`, B, {}), s2 = await must("POST", `${A}/share`, B, { scope: "full", expires_days: 1 });
const tok = (x: string) => x.split("#t=")[1]!;
const o1 = await must("POST", "/shared", undefined, { token: tok(s1.url) }), o2 = await must("POST", "/shared", undefined, { token: tok(s2.url) });
check("shared summary has no receipts; full history verifies", !("receipts" in o1) && (await verifyReceiptLog(o2.log, o2.lender_pubkey, d.id, o2.log_head)).ok);
await must("DELETE", `${A}/shares/${s1.share_id}`, B);
check("a withdrawn link stops working", (await call("POST", "/shared", undefined, { token: tok(s1.url) })).s === 404);

// Real AI wording: the server rejects any number that is not in the facts
const asks: [string, string, Record<string, unknown>][] = [["explain_contract", "pcm", {}], ["balance", "yo", {}], ["affordability", "en", { earnings_per_day: "90000", costs_per_day: "85000" }], ["credit_summary", "ha", {}]];
for (const [topic, language, extra] of asks) {
  const t = Date.now(), r = await call("POST", `${A}/assist`, B, { topic, language, ...extra });
  check(`AI ${topic} (${language})`, r.s === 200, `${Date.now() - t} ms: ${(r.j.text ?? JSON.stringify(r.j)).slice(0, 260)}`);
}
const rk = await call("POST", `${A}/risk`, L, {});
check("AI record summary for the lender", rk.s === 200, (rk.j.text ?? JSON.stringify(rk.j)).slice(0, 260));
log(fail ? `FEATURES LIVE: FAIL (${fail})` : "FEATURES LIVE: PASS");
process.exit(fail ? 1 : 0);
