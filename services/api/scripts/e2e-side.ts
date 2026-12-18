/**
 * Live testnet: paid audit through the SDK, usage batches, care steps and the lender register.
 * Env: API_URL, API_BEARER_LENDER, BUYER_RPC_URL, BUYER_RPC_TOKEN. The buyer-test node pays; nothing is simulated except the meter.
 */
import { randomBytes } from "node:crypto";
import { channelStateName, FiberClient } from "@titlo/fiber";
import { checkLender, meterLoad, meterSpend, newMeter, testnetClient, verifySideReceipt } from "@titlo/ckb";
import { meterLink, type Hex32 } from "@titlo/core";
import { fiberWallet, Titlo } from "../../../packages/sdk/src/index.js";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1", L = process.env.API_BEARER_LENDER!;
const buyer = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const t0 = Date.now(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)); let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; console.log(new Date().toISOString().slice(11, 19), ok ? "PASS" : "FAIL", l, x); };
async function api(m: string, p: string, token?: string, body?: unknown) { const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); const j: any = await r.json(); if (!r.ok) throw new Error(`${m} ${p} ${r.status} ${JSON.stringify(j.error)}`); return j; }
const until = async (fn: () => Promise<boolean>, ms = 45_000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return Date.now() - s; await sleep(400); } return -1; };
const balance = async () => { const c = (await buyer.listChannels({})).channels.find((x) => channelStateName(x.state) === "ChannelReady" && !(x as any).funding_udt_type_script)!; return BigInt(c.local_balance); };
const pay = (invoice: string) => buyer.sendPayment({ invoice, max_fee_amount: "0x989680" });
const status = async (h: string) => (await buyer.getPayment(h as Hex32)).status;

const hub = await api("GET", "/hub"), ag = await api("POST", "/agreements", L, { asset_type: "solar", asset_description: "Side payments test kit", n: 10, cooling_off_days: 0, unit_price: "100000000", cash_price: "1000000000", hp_price: "1200000000", deposit: "200000000", buyer_pubkey: (await buyer.nodeInfo()).pubkey });
const A = `/agreements/${ag.id}`, T = ag.buyer_token as string;

const reg = await checkLender(testnetClient(), ag.lenderCkbPubkey, hub.lender_node_pubkey);
check("register: this lender and node are approved on CKB", reg.approved, reg.approved ? reg.approval.tx : reg.reason);
check("register: a lender's key with another node is refused", !(await checkLender(testnetClient(), ag.lenderCkbPubkey, "02" + "11".repeat(32))).approved);
check("register: an unknown lender is refused", !(await checkLender(testnetClient(), "0x02" + "22".repeat(32))).approved);

// --- paid audit, through the SDK
const log: any[] = [], titlo = new Titlo({ wallet: fiberWallet(buyer), baseUrl: API, payees: [hub.lender_node_pubkey], maxPerAudit: 100_000_000n, maxPerDay: 300_000_000n, signer: ag.lenderCkbPubkey, log: (e) => log.push(e) });
const DOC = "HIRE PURCHASE AGREEMENT. Goods: one electric motorcycle. The cash price of the goods is NGN 900,000. The hirer pays a deposit of NGN 100,000 and then 365 daily instalments of NGN 3,500 each. The total hire-purchase price is NGN 1,200,000. The owner may take back the goods at any time without a court order, even after the hirer has paid more than half of the price.";
const b0 = await balance(); let s = Date.now();
const r = await titlo.audit(DOC), b1 = await balance();
check("paid audit: report delivered, receipt signature checked", r.payment.state === "settled" && r.findings.length > 0, `${Date.now() - s} ms, hash ${r.payment.payment_hash}`);
check("paid audit: 1 CKB plus the route fee left the buyer", b0 - b1 >= 100_000_000n && b0 - b1 < 110_000_000n, `${b0 - b1} shannons, fee quoted ${log.find((e) => e.event === "paying")?.fee}`);
s = Date.now();
const e = await titlo.audit(new Uint8Array([0xff, 0xfe, 0x00, 0x01, 0x80, 0x99, 0x03, 0x04])).then(() => null, (x) => x), b2 = await balance();
check("corrupt file: cancelled, buyer's own node confirms the money is back", e?.code === "audit_failed" && e.details.money_back && b2 === b1, `${Date.now() - s} ms, hash ${e?.details?.payment_hash} "${e?.message}"`);
check("a limit below the price: refused before paying", (await new Titlo({ wallet: fiberWallet(buyer), baseUrl: API, payees: [hub.lender_node_pubkey], maxPerAudit: 1n, maxPerDay: 10n }).audit(DOC).then(() => "", (x) => x.code)) === "limit_exceeded" && (await balance()) === b2);

// --- usage batch
const SEC = ("0x" + randomBytes(32).toString("hex")) as Hex32, SID = ("0x" + randomBytes(32).toString("hex")) as Hex32;
const q = await api("POST", `${A}/meter`, T, { session_id: SID, root: await meterLink(SEC, SID, 20, 0), units: 20 });
s = Date.now(); await pay(q.invoice); let b: any;
await until(async () => { b = await api("GET", `${A}/meter/${SID}`, T); return !!b.session; });
check("usage: one payment for 20 kWh, batch issued after it settled", b.payment === "Paid" && b.session?.units === 20 && (await verifySideReceipt(b.receipt, ag.lenderCkbPubkey)), `${Date.now() - s} ms, hash ${b.payment_hash}`);
const m = await meterLoad(newMeter(ag.id, b.meter_id, ag.lenderCkbPubkey), b.session), y3 = await meterLink(SEC, SID, 20, 3); if (!m.ok) throw new Error(m.reason);
const u = await meterSpend(m.state, SID, 3, y3);
check("usage: meter counts 3 kWh offline, refuses the same units again and made-up units", u.ok && !(await meterSpend(u.ok ? u.state : m.state, SID, 3, y3)).ok && !(await meterSpend(m.state, SID, 4, "0x" + "44".repeat(32))).ok);
check("usage: the server accepts the customer's link", (await api("POST", `${A}/meter/${SID}/usage`, T, { k: 3, link: y3 })).used === 3);

// --- care steps: take one, give one back
const o = await api("POST", `${A}/care`, L, { title: "Panel repair", step_hours: 1, steps: [{ label: "Inspection", amount: "50000000" }, { label: "New panel", amount: "100000000" }] }), step = async (n: number) => (await api("GET", `${A}/care`, T)).orders[0].steps[n - 1];
const c1 = await api("POST", `${A}/care/${o.id}/steps/1/invoice`, T, {}); await pay(c1.invoice); await until(async () => (await step(1)).state === "Received");
const c2 = await api("POST", `${A}/care/${o.id}/steps/2/invoice`, T, {}); await pay(c2.invoice); await until(async () => (await step(2)).state === "Received");
check("care: two steps held at once, each with its own hash", c1.payment_hash !== c2.payment_hash && (await step(1)).state === "Received" && (await step(2)).state === "Received");
await api("POST", `${A}/care/${o.id}/steps/1/settle`, L, {}); s = Date.now(); await api("POST", `${A}/care/${o.id}/steps/2/cancel`, L, { reason: "panel not delivered" });
const ms = await until(async () => (await status(c2.payment_hash)) === "Failed");
check("care: step 1 taken, step 2 given back and confirmed by the buyer's node", (await step(1)).state === "Paid" && ms >= 0 && (await until(async () => (await status(c1.payment_hash)) === "Success")) >= 0, `back after ${Date.now() - s} ms`);
const st = await api("GET", `${A}/status`, T);
check("none of these payments moved ownership", st.units_paid === 0 && (st.units_credited ?? 0) === 0);
console.log(fail ? `SIDE PAYMENTS LIVE: FAIL (${fail})` : `SIDE PAYMENTS LIVE: PASS in ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(fail ? 1 : 0);
