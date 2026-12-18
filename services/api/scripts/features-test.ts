/** Offline: rights pack, AI wording checks, grace decisions, share links, payer/agent, scheme totals, demo lender key, repeat-safe writes. */
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ccc, testnetClient, verifyDayPass } from "@titlo/ckb";
import { sha256, type Hex32 } from "@titlo/core";
import { ContractAuditor } from "../src/ai.js";
import { affordability, strayNumbers } from "../src/assist.js";
import { Audit } from "../src/audit.js";
import { demoLimitsFromEnv } from "../src/demo.js";
import { buildServer } from "../src/server.js";
import { TitloService } from "../src/service.js";
import { Store } from "../src/store.js";

let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"} ${l} ${x}`); };

const inv = new Map<string, string>();
let keysends = 0, agentPays = 0;
const fiber = {
  newInvoice: async (p: { payment_preimage?: Hex32; payment_hash?: Hex32 }) => { const h = p.payment_hash ?? (await sha256(p.payment_preimage!)); inv.set(h, "Open"); return { invoice_address: `fibt1${h.slice(2, 12)}`, invoice: { data: { payment_hash: h } } }; },
  getInvoice: async (h: string) => ({ status: inv.get(h) }), cancelInvoice: async (h: string) => { inv.set(h, "Cancelled"); return { status: "Cancelled" }; },
  settleInvoice: async (h: string) => { inv.set(h, "Paid"); },
  sendPayment: async () => { keysends++; return { payment_hash: "0x" + randomBytes(32).toString("hex"), status: "Success" }; }, getPayment: async () => ({ status: "Success" }),
};
const t = join(tmpdir(), `titlo-feat-${randomBytes(4).toString("hex")}`);
const store = new Store(`${t}.json`, randomBytes(32));
const svc = new TitloService(store, fiber as never, new ccc.SignerCkbPrivateKey(testnetClient(), "0x" + "01".repeat(32)));
svc.tngn = { code_hash: ("0x" + "25".repeat(32)) as Hex32, hash_type: "type", args: "0x92" };
svc.demoLimits = { ...demoLimitsFromEnv({}), perAddress: 99 };
const written: { kind: string; body: Record<string, unknown> }[] = [];
Object.assign(svc as unknown as Record<string, unknown>, { chainWrite: async (kind: string, body: Record<string, unknown>) => { written.push({ kind, body }); return { txHash: "0x" + "ab".repeat(32), explorer: "x" }; } });
(svc as unknown as { ckb: { getBalance: () => Promise<bigint> } }).ckb.getBalance = async () => 10n ** 13n;
svc.agent = { sendPayment: async (p: { invoice: string }) => { agentPays++; for (const [h] of inv) if (p.invoice === `fibt1${h.slice(2, 12)}`) inv.set(h, "Paid"); return { status: "Success" }; }, getPayment: async () => ({ status: "Success" }) } as never;

// Scripted AI: first reply invents a number, second is honest.
let aiCalls = 0, replies: string[] = [];
const fakeFetch = (async () => { aiCalls++; return new Response(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? "{}" } }] })); }) as unknown as typeof fetch;
const LENDER = "lender-key-for-this-test-only", SCHEME = "scheme-key-for-this-test-only";
const audit = new Audit(`${t}.jsonl`, [{ id: "main", token: LENDER, caps: { rebatePerCall: 10n ** 9n, rebatePerDay: 10n ** 10n, holdActionsPerDay: 99 } }]);
const app = buildServer(svc, { buyer: "b".repeat(40), scheme: SCHEME }, audit, { add: () => ({}), list: () => [], deliveries: () => [] } as never, new ContractAuditor("k", undefined, fakeFetch));
app.log.level = "silent";
const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await app.inject({ method: method as "GET", url: `/api/v1${path}`, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body ? { payload: body as object } : {}) });
  return { s: r.statusCode, b: r.json() as any, h: r.headers };
};
const accept = (id: string, daysAgo = 0) => { const a = store.get(id)!; a.acceptance = { address: "ckt1-test", message: "", signature: "", identity: "", signType: "t", at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() }; a.buyerPubkey = "02" + "11".repeat(32); a.onchain.agreementTx = "0x" + "cd".repeat(32); return a; };
const payNow = async (id: string, units: number, B: string) => { const i = (await call("POST", `/agreements/${id}/invoices`, B, { units })).b; inv.set(i.payment_hash, "Paid"); await svc.tick(); return i; };

const d = (await call("POST", "/demo/agreements", undefined, { asset: "bike" })).b, e = (await call("POST", "/demo/agreements", undefined, { asset: "solar" })).b;
const a = accept(d.id, 2), B = d.buyer_token, L = d.lender_token;
accept(e.id);

// --- demo lender key stays in its lane
const exp = await call("GET", "/portfolio/export", L);
check("demo lender key sees only its own agreement", exp.s === 200 && exp.b.count === 1 && exp.b.agreements[0].agreement_id === d.id);
const csv = await app.inject({ method: "GET", url: "/api/v1/portfolio/export?format=csv", headers: { authorization: `Bearer ${L}` } });
check("its CSV has one row too", csv.body.trim().split("\n").length === 2);
const other = [await call("POST", `/agreements/${e.id}/rebates`, L, { amount: "1", reason: "x" }), await call("GET", `/agreements/${e.id}/receipts`, L), await call("POST", "/agreements", L, {}), await call("GET", "/lender/audit", L), await call("GET", "/webhooks", L), await call("POST", "/webhooks", L, { url: "https://x.example" }), await call("GET", "/lender/usage", L)];
check("refused elsewhere: other agreements, new agreements, audit, webhooks", other.every((r) => r.s === 401), other.map((r) => r.s).join());
check("the public view of another agreement stays public for it", (await call("GET", `/agreements/${e.id}`, L)).b.view === "public" && (await call("GET", `/agreements/${d.id}`, L)).b.view === "private");
check("no key material in any private view", !/lenderTokenHash|buyerTokenHash|seedEnc|tokenHash/.test(JSON.stringify((await call("GET", `/agreements/${d.id}`, B)).b)));

// --- someone else pays
const i1 = (await call("POST", `/agreements/${d.id}/invoices`, B, { units: 2 })).b;
const view = await call("GET", `/invoices/${i1.payment_hash}`);
check("invoice view is public and says nothing about the buyer", view.s === 200 && view.b.amount === "20000" && view.b.agent_can_pay && !JSON.stringify(view.b).includes(d.id));
const ap = await call("POST", "/agent/pay", undefined, { payment_hash: i1.payment_hash });
const ap2 = await call("POST", "/agent/pay", undefined, { payment_hash: i1.payment_hash });
check("agent pays a demo invoice; the days land on the buyer's agreement; asking twice pays once", ap.s === 200 && ap2.s === 200 && agentPays === 1 && svc.status(d.id).units_credited === 2 && ap.b.receipt_url.includes("/verify?"));
const big = await svc.createAgreement({ assetType: "bike", assetDescription: "Real", n: 10, currency: "tNGN", coolingOffDays: 0, unitPrice: 100n, cashPrice: 900n, hpPrice: 1000n, deposit: 0n, schemeId: "lagos-riders" });
accept(big.id); const i2 = (await call("POST", `/agreements/${big.id}/invoices`, big.buyerToken, { units: 1 })).b;
check("agent refuses agreements that are not demos", (await call("POST", "/agent/pay", undefined, { payment_hash: i2.payment_hash })).s === 400 && agentPays === 1);

// --- conditional day: pass while held, returned on cancel
const h = (await call("POST", `/agreements/${d.id}/invoices`, B, { kind: "hold" })).b; inv.set(h.payment_hash, "Received"); await svc.tick();
const ps = (await call("GET", `/agreements/${d.id}/passes`, B)).b;
check("a held day comes with a signed day pass", ps.passes.length === 1 && (await verifyDayPass(ps.passes[0].pass, a.lenderCkbPubkey, d.id) as any).ok !== false);
const can = await call("POST", `/agreements/${d.id}/holds/${h.link_index}/cancel`, L);
check("demo lender cancels the held day; nothing is credited", can.s === 200 && inv.get(h.payment_hash) === "Cancelled" && svc.status(d.id).units_credited === 2);

// --- grace: the lender decides
const g = await call("POST", `/agreements/${d.id}/grace`, B, { days: 2, reason: "bad week" });
const twice = await call("POST", `/agreements/${d.id}/grace`, B, { days: 1, reason: "again" });
check("grace request waits for the lender; only one at a time", g.b.status === "pending" && !g.b.pass && twice.s === 400);
check("the buyer cannot approve their own request", (await call("POST", `/agreements/${d.id}/grace/${g.b.request_id}/approve`, B)).s === 401);
const before = svc.arrearsOf(a).arrears_units;
const ok = await call("POST", `/agreements/${d.id}/grace/${g.b.request_id}/approve`, L);
const gp = (await call("GET", `/agreements/${d.id}/passes`, B)).b.grace[0];
check("lender approves: signed pass for the buyer, arrears shift, no second decision", ok.b.status === "approved" && gp.status === "approved" && !!gp.pass && svc.arrearsOf(a).arrears_units <= before && (await call("POST", `/agreements/${d.id}/grace/${g.b.request_id}/decline`, L)).s === 400);
check("more than 3 days in total refused", (await call("POST", `/agreements/${d.id}/grace`, B, { days: 2, reason: "more" })).s === 422);

// --- sharing
const s1 = (await call("POST", `/agreements/${d.id}/share`, B, {})).b, s2 = (await call("POST", `/agreements/${d.id}/share`, B, { scope: "full", expires_days: 1 })).b;
const tok = (u: string) => u.split("#t=")[1]!;
const o1 = (await call("POST", "/shared", undefined, { token: tok(s1.url) })).b, o2 = (await call("POST", "/shared", undefined, { token: tok(s2.url) })).b;
check("summary link shows totals only", o1.summary.units_credited === 2 && !("receipts" in o1) && !/ckt1|payment_hash|02111/.test(JSON.stringify(o1)));
check("full link shows receipts and the signed log", o2.receipts.length === 1 && o2.log.length >= 1 && o2.receipts[0].verify_url.includes("/verify?"));
check("a lender key cannot make a share link", (await call("POST", `/agreements/${d.id}/share`, L, {})).s === 401 && (await call("POST", `/agreements/${d.id}/share`, LENDER, {})).s === 401);
const rv = await call("DELETE", `/agreements/${d.id}/shares/${s1.share_id}`, B);
store.get(d.id)!.shares!.find((x) => x.id === s2.share_id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
check("withdrawn and expired links stop working", rv.s === 200 && (await call("POST", "/shared", undefined, { token: tok(s1.url) })).s === 404 && (await call("POST", "/shared", undefined, { token: tok(s2.url) })).s === 404);

// --- rights pack
await svc.recordTender(d.id, 10_000n, "cash"); await payNow(d.id, 3, B); // 100 + 500 of 800 = 75%, past 3/5
const packs = await Promise.all(["en", "pcm", "yo", "ha"].map(async (l) => (await call("POST", `/agreements/${d.id}/rights-pack`, B, { language: l })).b));
check("rights pack in 4 languages with the same figures", packs.every((p) => p.documents.length === 5 && p.documents[0].text.includes("600.00 tNGN") && p.documents[0].text.includes("800.00 tNGN") && p.documents[0].text.includes("75%")) && new Set(packs.map((p) => p.documents[0].text)).size === 4);
const s9 = packs[0].documents.find((x: any) => x.id === "s9_status").text;
check("s.9: reached at 3/5 from receipts; the refused attempt is listed but not counted", s9.includes("threshold reached") && s9.includes("480.00 tNGN") && s9.includes("not counted above"));
const st = (await call("GET", `/agreements/${e.id}/statement`, e.buyer_token)).b;
await svc.recordTender(e.id, 80_000n, "cash"); const st2 = (await call("GET", `/agreements/${e.id}/statement`, e.buyer_token)).b;
check("signed statement: a claimed refused payment never makes s.9 'reached'", st.s9.reached === false && st2.s9.reached === false && st2.evidence.tenders.length === 1);
const dis = await call("POST", `/agreements/${d.id}/disputes`, B, { reason: "Charged while the bike was in the workshop" });
const dw = written.find((w) => w.kind === "dispute")!;
check("dispute: only a hash goes on CKB; one per demo", dis.s === 201 && !JSON.stringify(dw.body).includes("workshop") && dw.body.record_hash === dis.b.recordHash && (await call("POST", `/agreements/${d.id}/disputes`, B, { reason: "second one" })).s === 422);

// --- AI wording
check("numbers check: commas and trailing zeros match, invented ones are caught", strayNumbers("You paid 1,200.00 of 3500, on 18 December 2026", { p: "1200 tNGN", t: "3,500.00", d: "2026-12-18" }).length === 0 && strayNumbers("You paid 1300", { p: "1200" })[0] === "1300");
replies = ['{"text":"You have paid 999.00 tNGN and you are doing fine."}', '{"text":"You have paid 600.00 tNGN of 800.00 tNGN so far."}'];
const w = await call("POST", `/agreements/${d.id}/assist`, B, { topic: "balance", language: "pcm" });
check("an invented figure is rejected and asked for again", w.s === 200 && aiCalls === 2 && w.b.text.includes("600.00") && w.b.language === "Nigerian Pidgin");
replies = Array(3).fill('{"text":"You have paid 999.00 tNGN and you are doing fine."}');
check("three bad replies give an error, never a wrong figure", (await call("POST", `/agreements/${d.id}/assist`, B, { topic: "balance" })).s === 503);
const af = affordability({ unit: 3500n, arrearsUnits: 4, earnings: 9000n, costs: 4500n }), af2 = affordability({ unit: 3500n, arrearsUnits: 4, earnings: 5000n, costs: 4500n });
check("affordability sums", af.fits && af.spare_each_day === 1000n && af.days_to_catch_up === 14 && !af2.fits && af2.short_each_day === 3000n && af2.days_to_catch_up === null);
check("affordability needs both figures", (await call("POST", `/agreements/${d.id}/assist`, B, { topic: "affordability" })).s === 400);

// --- scheme
const sc = await call("GET", "/schemes/demo-riders/summary");
check("demo scheme is public, totals only", sc.s === 200 && sc.b.riders === 2 && sc.b.protected === 1 && sc.b.disputes === 1 && !JSON.stringify(sc.b).includes(d.id.slice(2, 12)));
check("other schemes need the scheme key", (await call("GET", "/schemes/lagos-riders/summary")).s === 401 && (await call("GET", "/schemes/lagos-riders/summary", SCHEME)).b.riders === 1 && (await call("GET", "/schemes/lagos-riders/summary", L)).s === 401);

// --- repeat-safe writes
const k = { "idempotency-key": "rebate-0001" }, ks0 = keysends;
const r = await Promise.all([1, 2, 3].map(() => call("POST", `/agreements/${big.id}/rebates`, LENDER, { amount: "100", reason: "goodwill" }, k)));
check("the same rebate sent 3 times at once pays once, with the same answer", r.every((x) => x.s === 201 && x.b.paymentHash === r[0]!.b.paymentHash) && keysends === ks0 + 1, `${keysends - ks0}`);
check("same key with another amount is refused; another caller cannot read the reply", (await call("POST", `/agreements/${big.id}/rebates`, LENDER, { amount: "200", reason: "goodwill" }, k)).s === 400 && (await call("POST", `/agreements/${big.id}/rebates`, undefined, { amount: "100", reason: "goodwill" }, k)).s === 401);
const cap = await call("POST", `/agreements/${d.id}/rebates`, L, { amount: "10001", reason: "goodwill" }), cap1 = await call("POST", `/agreements/${d.id}/rebates`, L, { amount: "10000", reason: "goodwill" }), cap2 = await call("POST", `/agreements/${d.id}/rebates`, L, { amount: "1", reason: "goodwill" });
check("demo lender rebates are capped at 100 tNGN a day", cap.s === 422 && cap1.s === 201 && cap2.s === 422);
const h1 = audit.head().head; await svc.anchorAudit(audit.head()); await svc.anchorAudit(audit.head());
check("audit log head written to CKB once a day", written.filter((x) => x.kind === "audit").length === 1 && written.find((x) => x.kind === "audit")!.body.head === h1);
console.log(fail ? `FEATURES: FAIL (${fail})` : "FEATURES: PASS");
process.exit(fail ? 1 : 0);
