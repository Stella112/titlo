/** Offline: paid audit, SDK, usage batches and care steps against a scripted Fiber node. No network. */
import { randomBytes, createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ccc, meterLoad, meterSpend, newMeter, testnetClient, verifySideReceipt } from "@titlo/ckb";
import { meterLink, sha256, TERMS_VERSION, type Hex32 } from "@titlo/core";
import { Titlo, type Wallet } from "../../../packages/sdk/src/index.js";
import { Audit } from "../src/audit.js";
import { demoLimitsFromEnv } from "../src/demo.js";
import { ApiError } from "../src/errors.js";
import { buildServer } from "../src/server.js";
import { TitloService } from "../src/service.js";
import { Store } from "../src/store.js";
import { Webhooks } from "../src/webhooks.js";

let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " | " + x : ""}`); };
const r32 = () => ("0x" + randomBytes(32).toString("hex")) as Hex32, NODE = "02" + "ab".repeat(32);
interface F { status: string; amount: string; description: string; expiry: string; udt?: unknown }
const inv = new Map<string, F>(); let settles = 0, cancels = 0, failSettle = false;
const fiber = {
  nodeInfo: async () => ({ pubkey: NODE }),
  newInvoice: async (p: any) => { const h = p.payment_hash ?? (await sha256(p.payment_preimage)); if (inv.has(h)) throw new Error("invoice already exists"); inv.set(h, { status: "Open", amount: p.amount, description: p.description, expiry: p.expiry }); return { invoice_address: `fibt-${h}`, invoice: { data: { payment_hash: h } } }; },
  getInvoice: async (h: string) => ({ status: inv.get(h)!.status }),
  cancelInvoice: async (h: string) => { cancels++; inv.get(h)!.status = "Cancelled"; return { status: "Cancelled" }; },
  settleInvoice: async (h: string, pre: Hex32) => { if (failSettle) throw new Error("node down"); if ((await sha256(pre)) !== h) throw new Error("wrong preimage"); settles++; inv.get(h)!.status = "Paid"; },
  listChannels: async () => ({ channels: [] }),
};
const base = join(tmpdir(), `titlo-side-${randomBytes(4).toString("hex")}`);
const key = randomBytes(32), store = new Store(`${base}.json`, key), signer = new ccc.SignerCkbPrivateKey(testnetClient(), "0x" + "01".repeat(32));
const svc = new TitloService(store, fiber as never, signer);
svc.demoLimits = demoLimitsFromEnv({});
Object.assign(svc as object, { chainWrite: async () => ({ txHash: r32(), explorer: "x" }) });
let mode: "good" | "none" | "down" = "good", audits = 0;
const auditor = { audit: async () => { audits++; await new Promise((r) => setTimeout(r, 30)); if (mode === "down") throw new ApiError("ai_unavailable", "the AI service did not answer; try again");
  return { findings: [{ level: "problem", title: "You would pay more" }], corrections: [], computed: null, figures: mode === "none" ? { cash_price: null, stated_total: null, instalment_amount: null, instalment_count: null } : { cash_price: { amount: 1, quote: "1" }, stated_total: null, instalment_amount: null, instalment_count: null } }; } };
const side = svc.enableSide(auditor as never);
const events: string[] = []; side.webhooks = { emit: (t: string) => { events.push(t); } } as unknown as Webhooks;
const LENDER = "lender-key-for-this-test-only", audit = new Audit(`${base}.jsonl`, [{ id: "main", token: LENDER, caps: { rebatePerCall: 1n, rebatePerDay: 1n, holdActionsPerDay: 99 } }]);
await svc.init();
const app = buildServer(svc, { buyer: "buyer-key-for-this-test-only" }, audit, new Webhooks(`${base}.wh`), auditor as never);
const call = async (m: string, u: string, o: { tok?: string; body?: unknown; hash?: string } = {}) => { const r = await app.inject({ method: m as never, url: "/api/v1" + u, headers: { ...(o.tok ? { authorization: `Bearer ${o.tok}` } : {}), ...(o.hash ? { "x-titlo-payment-hash": o.hash } : {}) }, payload: o.body as never }); return { s: r.statusCode, j: r.json() as any }; };
const pay = (h: string) => { inv.get(h)!.status = "Received"; };
const DOC = "Hire purchase contract. Cash price NGN 900,000. Deposit NGN 100,000. 365 daily instalments of NGN 3,500.";

// --- paid audit
let q = await call("POST", "/audit", { body: { text: DOC } });
check("no payment: 402 with invoice, hash, amount, currency, expiry, reference", q.s === 402 && ["invoice", "payment_hash", "amount", "currency", "expires_at", "agreement_ref"].every((k) => q.j[k]) && q.j.error.code === "payment_required");
const h = q.j.payment_hash as string;
check("hash sent before paying: still 402, no audit run", (await call("POST", "/audit", { body: { text: DOC }, hash: h })).s === 402 && audits === 0);
pay(h);
check("the payment cannot buy an audit of another document", (await call("POST", "/audit", { body: { text: DOC + " changed" }, hash: h })).s === 400 && audits === 0);
const two = await Promise.all([0, 1].map(() => call("POST", "/audit", { body: { text: DOC }, hash: h })));
check("two requests at once: one audit, one settlement, same report", two.every((x) => x.s === 200) && audits === 1 && settles === 1 && two[0]!.j.report_hash === two[1]!.j.report_hash);
check("signed receipt names the payment and the document", await verifySideReceipt(two[0]!.j.receipt, signer.publicKey) && two[0]!.j.receipt.payment_hash === h && two[0]!.j.receipt.content_hash === "0x" + createHash("sha256").update(DOC).digest("hex"));
check("repeat after settlement: same report, not charged again", (await call("POST", "/audit", { body: { text: DOC }, hash: h })).s === 200 && audits === 1 && settles === 1);
const bad = async (label: string, body: object, want: RegExp, m: typeof mode = "good") => { mode = m; const s0 = settles, c0 = cancels, a = await call("POST", "/audit", { body }); pay(a.j.payment_hash); const r = await call("POST", "/audit", { body, hash: a.j.payment_hash }), again = await call("POST", "/audit", { body, hash: a.j.payment_hash });
  check(label, r.s === 422 && r.j.error.code === "audit_failed" && want.test(r.j.error.message) && settles === s0 && cancels === c0 + 1 && again.s === 422, r.j.error?.message); mode = "good"; };
await bad("corrupt file: cancelled, not charged", { file_base64: Buffer.from([0xff, 0xfe, 0, 1, 2, 3, 0x80, 0x99]).toString("base64") }, /damaged/);
await bad("too short: cancelled", { text: "hello" }, /too short/);
await bad("AI down: cancelled", { text: DOC }, /did not answer/, "down");
await bad("no contract terms: cancelled", { text: "A long story about a bicycle and a dog that never mentions any price at all, nor any contract." }, /no contract terms/, "none");
check("webhooks audit.settled and audit.cancelled", events.filter((e) => e === "audit.settled").length === 1 && events.filter((e) => e === "audit.cancelled").length === 4);
q = await call("POST", "/audit", { body: { text: DOC } }); pay(q.j.payment_hash); failSettle = true;
const broke = await call("POST", "/audit", { body: { text: DOC }, hash: q.j.payment_hash }), ran = audits; failSettle = false;
const healed = await call("POST", "/audit", { body: { text: DOC }, hash: q.j.payment_hash });
check("settlement error: report withheld; the retry settles without a second audit", broke.s >= 500 && !broke.j.findings && healed.s === 200 && audits === ran);
check("report is stored encrypted", !JSON.stringify(store.side.pays).includes("You would pay more"));

// --- SDK
const paid = new Map<string, string>(); let swap: string | null = null, paidCount = 0;
const le = "0x";
const wallet: Wallet = {
  parse: async (i) => { const hh = i.slice(5), x = inv.get(hh)!; return { currency: "Fibt", amount: x.amount, signature: "s", data: { timestamp: "0x" + Date.now().toString(16), payment_hash: hh, attrs: [{ payee_public_key: swap ?? NODE }, { expiry_time: x.expiry }, { description: x.description }, { hash_algorithm: "sha256" }] } }; },
  quoteFee: async () => 100n, pay: async (i) => { paidCount++; pay(i.slice(5)); paid.set(i.slice(5), "x"); }, status: async (hh) => { const s = inv.get(hh)!.status; return s === "Cancelled" ? "Failed" : s === "Paid" ? "Success" : "Inflight"; },
};
void le; void TERMS_VERSION;
const inject = (async (u: string, o: any) => { const r = await app.inject({ method: "POST", url: new URL(u).pathname, headers: o.headers, payload: o.body }); return new Response(r.body, { status: r.statusCode }); }) as unknown as typeof fetch;
const mk = (x = {}) => new Titlo({ wallet, baseUrl: "http://t/api/v1", payees: [NODE], maxPerAudit: 100_000_000n, maxPerDay: 250_000_000n, maxFee: 1_000_000n, signer: signer.publicKey, fetch: inject, ...x });
const t1 = mk(); const code = async (p: Promise<unknown>) => p.then(() => "ok", (e) => e.code as string);
check("SDK pays and returns a report with a checked receipt", (await t1.audit(DOC)).payment.state === "settled");
const e1 = await t1.audit(new Uint8Array([0xff, 0xfe, 0, 1, 2])).catch((e) => e);
check("SDK with a corrupt file: audit_failed and money confirmed back", e1.code === "audit_failed" && e1.details.money_back === true);
check("money back does not use up the day's limit; the third paid audit does", (await code(t1.audit(DOC + " a"))) === "ok" && (await code(t1.audit(DOC + " b"))) === "limit_exceeded");
const n0 = paidCount;
check("SDK refuses a price over the limit", (await code(mk({ maxPerAudit: 99_999_999n }).audit(DOC))) === "limit_exceeded");
swap = "03" + "cd".repeat(32); check("SDK refuses an invoice that pays someone else", (await code(mk().audit(DOC))) === "invoice_refused"); swap = null;
check("SDK: tNGN invoice without a token script is refused or unavailable", ["invoice_refused", "invalid_input"].includes(await code(mk({ currency: "tNGN" }).audit(DOC))));
check("nothing was paid in the refused cases", paidCount === n0);

// --- usage batches
const mkAg = async () => (await call("POST", "/agreements", { tok: LENDER, body: { asset_type: "solar", asset_description: "Kit", n: 30, cooling_off_days: 0, unit_price: "1000", cash_price: "30000", hp_price: "31000", deposit: "1000", buyer_pubkey: NODE } })).j;
const ag = await mkAg(), T = ag.buyer_token, A = `/agreements/${ag.id}`, ag2 = await mkAg();
const SEC = r32(), SID = r32(), root = await meterLink(SEC, SID, 20, 0);
const b = await call("POST", `${A}/meter`, { tok: T, body: { session_id: SID, root, units: 20 } });
check("20 kWh cost 20 x a tenth of a day; invoice names the customer's root", b.s === 201 && b.j.amount === "2000" && inv.get(b.j.payment_hash)!.description.includes(root.slice(0, 18)));
check("no batch before payment; usage refused", b.j.session === null && (await call("POST", `${A}/meter/${SID}/usage`, { tok: T, body: { k: 1, link: r32() } })).s === 400);
pay(b.j.payment_hash); await side.tick();
const got = (await call("GET", `${A}/meter/${SID}`, { tok: T })).j, st = (await call("GET", `${A}/status`)).j;
check("paid: batch issued, receipt signed, ownership progress unchanged", got.payment === "Paid" && got.session.root === root && await verifySideReceipt(got.receipt, signer.publicKey) && st.units_credited === 0 && st.units_paid === 0);
const L = await meterLoad(newMeter(ag.id, got.meter_id, ag.lenderCkbPubkey), got.session), y7 = await meterLink(SEC, SID, 20, 7);
check("the meter takes the batch and counts released units offline", L.ok && (await meterSpend(L.state, SID, 7, y7)).ok);
check("provider cannot invent usage; customer's link is accepted; replay refused", (await call("POST", `${A}/meter/${SID}/usage`, { tok: T, body: { k: 7, link: r32() } })).s === 400 && (await call("POST", `${A}/meter/${SID}/usage`, { tok: T, body: { k: 7, link: y7 } })).j.used === 7 && (await call("POST", `${A}/meter/${SID}/usage`, { tok: T, body: { k: 6, link: await meterLink(SEC, SID, 20, 6) } })).s === 400);
check("same batch id or chain cannot be bought twice, even on another agreement", (await call("POST", `${A}/meter`, { tok: T, body: { session_id: SID, root: r32(), units: 5 } })).s === 400 && (await call("POST", `/agreements/${ag2.id}/meter`, { tok: ag2.buyer_token, body: { session_id: r32(), root, units: 5 } })).s === 400);
check("another agreement's buyer cannot read it", (await call("GET", `/agreements/${ag.id}/meter`, { tok: ag2.buyer_token })).s === 401);

// --- care steps
const plan = { title: "Brake repair", steps: [{ label: "Inspect", amount: "500" }, { label: "Parts", amount: "2000" }, { label: "Road test", amount: "500" }] };
check("only the lender makes a plan; steps are capped", (await call("POST", `${A}/care`, { tok: T, body: plan })).s === 401 && (await call("POST", `${A}/care`, { tok: LENDER, body: { ...plan, steps: [{ label: "Big", amount: "5001" }] } })).s === 422);
const c = (await call("POST", `${A}/care`, { tok: LENDER, body: plan })).j, S = (n: number, w: string, tok = LENDER) => call("POST", `${A}/care/${c.id}/steps/${n}/${w}`, { tok, body: {} });
check("step 2 cannot be paid before step 1", (await S(2, "invoice", T)).s === 400);
const s1 = (await S(1, "invoice", T)).j; pay(s1.payment_hash); await side.tick(); const s2 = (await S(2, "invoice", T)).j; pay(s2.payment_hash); await side.tick();
check("each step has its own payment hash; at most two held", s1.payment_hash !== s2.payment_hash && (await S(3, "invoice", T)).j.error.code === "hold_pending");
check("buyer cannot settle", (await S(1, "settle", T)).s === 401);
check("lender settles step 1 and gives back step 2", (await S(1, "settle")).j.step.state === "Paid" && (await S(2, "cancel")).j.step.state === "Cancelled");
check("a decided step cannot be decided again", (await S(1, "cancel")).s === 404 && (await S(2, "settle")).s === 404);
const s2b = (await S(2, "invoice", T)).j; pay(s2b.payment_hash); await side.tick(); store.side.pays[s2b.payment_hash]!.expiresAt = new Date(Date.now() + 30_000).toISOString(); await side.tick();
check("a step nobody decides is given back, and a retry has a new hash", s2b.payment_hash !== s2.payment_hash && store.side.pays[s2b.payment_hash]!.state === "Cancelled");
check("care never counts toward ownership; lender decisions are in the audit log", (await call("GET", `${A}/status`)).j.units_credited === 0 && audit.list().filter((x) => x.action === "hold.settle" || x.action === "hold.cancel").length >= 2);
const re = new Store(`${base}.json`, key); await store.save(); await re.load();
check("everything survives a restart", Object.keys(re.side.pays).length === Object.keys(store.side.pays).length && Object.keys(re.side.meters).length === 1);
await app.close();
console.log(fail ? `SIDE PAYMENTS: FAIL (${fail})` : "SIDE PAYMENTS: PASS"); process.exit(fail ? 1 : 0);
