/**
 * Phase 11 gate (testnet): lender MCP tools with per-key caps + audit, and HMAC-signed webhooks.
 * Runs on the VPS. MCP calls use the "agent" lender key (tight caps) via the official MCP SDK client.
 * Env: API_BEARER_LENDER, API_BEARER_LENDER_AGENT (from /opt/titlo/secrets/api.env).
 */
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { FiberClient } from "@titlo/fiber";

const API = "http://127.0.0.1:8840/api/v1", MCP = "http://127.0.0.1:8850/mcp";
const L = process.env.API_BEARER_LENDER!, AGENT = process.env.API_BEARER_LENDER_AGENT!;
const CKB = 100_000_000n;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown) {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`); return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 120_000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(1500); }
}

// --- webhook receiver: verifies Titlo-Signature exactly as docs/webhooks.md describes ---
function verifyWebhook(secret: string, header: string | undefined, raw: string, toleranceS = 300) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > toleranceS) return false;
  const want = createHmac("sha256", secret).update(`${m[1]}.${raw}`).digest();
  return timingSafeEqual(want, Buffer.from(m[2]!, "hex"));
}
let secret = "";
const got: { type: string; ok: boolean; data: any }[] = [];
let captured: { headers: Record<string, string>; raw: string } | undefined;
const recv = createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
    const ok = verifyWebhook(secret, req.headers["titlo-signature"] as string, raw);
    const evt = JSON.parse(raw);
    if (!captured && !req.headers["x-replay"]) captured = { headers: { "titlo-signature": String(req.headers["titlo-signature"]), "titlo-event": String(req.headers["titlo-event"]) }, raw };
    got.push({ type: evt.type, ok, data: evt.data });
    res.writeHead(ok ? 200 : 401).end();
  });
}).listen(8860, "127.0.0.1");

const wh = await api("POST", "/webhooks", L, { url: "http://127.0.0.1:8860/titlo" });
secret = wh.secret;
log(`webhook ${wh.id} registered for ${wh.events.length} event types`);

// --- MCP client with the agent key ---
const mcp = new Client({ name: "titlo-phase11-gate", version: "0.1.0" });
await mcp.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { authorization: `Bearer ${AGENT}` } } }));
const tools = (await mcp.listTools()).tools.map((t) => t.name);
check("MCP lists 14 tools incl. 6 lender tools", tools.length === 14 && ["titlo_create_agreement", "titlo_settle_day", "titlo_cancel_day", "titlo_send_rebate", "titlo_list_arrears", "titlo_export_portfolio"].every((t) => tools.includes(t)), tools.join(","));
const call = async (name: string, args: Record<string, unknown>) => {
  const r: any = await mcp.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  return { isError: !!r.isError, text, data: r.structuredContent ?? (r.isError ? JSON.parse(text) : undefined) };
};

const fiber = new FiberClient("http://127.0.0.1:8247");
const me = await fiber.nodeInfo();
const created = await call("titlo_create_agreement", { asset_type: "bike", asset_description: "Test motorbike (Phase 11, testnet)", n: 10, unit_price: String(CKB), cash_price: String(8n * CKB), hp_price: String(11n * CKB), deposit: String(CKB) });
check("titlo_create_agreement via MCP", !created.isError, created.text.split("\n")[0]);
const ag = created.data.agreement_id as string;
const buyerTok = String(created.data.buyer_link).split("#k=")[1]!;
await api("POST", `/agreements/${ag}/node`, buyerTok, { node_pubkey: me.pubkey });

async function holdPaid() {
  const h = await api("POST", `/agreements/${ag}/invoices`, buyerTok, { kind: "hold", hold_seconds: 3600 });
  const p = await fiber.sendPayment({ invoice: h.invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
  await until("hold received", async () => (await api("GET", `/agreements/${ag}/status`)).holds_pending.length === 1);
  return { day: h.link_index as number, hash: p.payment_hash };
}
// settle via MCP
const h1 = await holdPaid();
const s1 = await call("titlo_settle_day", { agreement_id: ag, day: h1.day });
const p1 = await until("buyer payment final", async () => { const x = await fiber.getPayment(h1.hash); return x.status === "Success" || x.status === "Failed" ? x : null; });
check("titlo_settle_day via MCP -> buyer payment Success", !s1.isError && p1.status === "Success", `day ${h1.day}`);
// cancel via MCP
const h2 = await holdPaid();
const c2 = await call("titlo_cancel_day", { agreement_id: ag, day: h2.day });
const p2 = await until("buyer payment final", async () => { const x = await fiber.getPayment(h2.hash); return x.status === "Success" || x.status === "Failed" ? x : null; });
check("titlo_cancel_day via MCP -> buyer payment Failed (held funds released)", !c2.isError && p2.status === "Failed", `day ${h2.day}`);

// rebates under the agent key's caps (1 CKB per call, 2 CKB per day by default)
const usage0 = await api("GET", "/lender/usage", AGENT);
log(`agent caps: per call ${Number(usage0.rebate_per_call) / 1e8} CKB, per day ${Number(usage0.rebate_per_day) / 1e8} CKB, used today ${Number(usage0.rebate_sent_today) / 1e8} CKB`);
const r1 = await call("titlo_send_rebate", { agreement_id: ag, amount: String(CKB), reason: "downtime goodwill" });
check("rebate 1 CKB within caps -> Success", !r1.isError && r1.data.status === "Success", r1.text.split("\n")[0]);
const r2 = await call("titlo_send_rebate", { agreement_id: ag, amount: String((3n * CKB) / 2n), reason: "too big" });
check("rebate 1.5 CKB refused: per-call cap", r2.isError && r2.data.error.code === "limit_exceeded", r2.data?.error?.message);
const r3 = await call("titlo_send_rebate", { agreement_id: ag, amount: String(CKB), reason: "downtime goodwill 2" });
check("second 1 CKB rebate -> Success (2 CKB used = daily cap)", !r3.isError && r3.data.status === "Success");
const r4 = await call("titlo_send_rebate", { agreement_id: ag, amount: String(CKB / 2n), reason: "over daily" });
check("rebate 0.5 CKB refused: daily cap", r4.isError && r4.data.error.code === "limit_exceeded", r4.data?.error?.message);

// buyer key cannot use lender tools
const buyerMcp = new Client({ name: "titlo-gate-buyer", version: "0.1.0" });
await buyerMcp.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { authorization: `Bearer ${buyerTok}` } } }));
const rb: any = await buyerMcp.callTool({ name: "titlo_send_rebate", arguments: { agreement_id: ag, amount: "1", reason: "x" } });
check("buyer token refused on lender money tool", !!rb.isError && JSON.parse(rb.content[0].text).error.code === "not_authorised");

const arrears = await call("titlo_list_arrears", {});
check("titlo_list_arrears", !arrears.isError, arrears.text.split("\n")[0]);
const exp = await call("titlo_export_portfolio", {});
check("titlo_export_portfolio includes this agreement", !exp.isError && exp.data.agreements.some((x: any) => x.agreement_id === ag), exp.text.split("\n")[0]);

// audit trail
const audit = (await api("GET", "/lender/audit", L)).audit.filter((a: any) => a.agreement_id === ag);
const acts = audit.map((a: any) => `${a.key}:${a.action}:${a.ok ? "ok" : "refused"}`).reverse();
check("audit records every money action incl. refusals", acts.join(" ") === "agent:hold.settle:ok agent:hold.cancel:ok agent:rebate.send:ok agent:rebate.send:refused agent:rebate.send:ok agent:rebate.send:refused", acts.join(" "));

// webhooks
await until("webhooks", async () => ["payment.received", "hold.settled", "hold.cancelled"].every((t) => got.some((g) => g.type === t && g.data.agreement_id === ag)), 30_000).catch(() => null);
const mine = got.filter((g) => g.data.agreement_id === ag);
check("webhooks received + signature verified: payment.received, hold.settled, hold.cancelled",
  ["payment.received", "hold.settled", "hold.cancelled"].every((t) => mine.some((g) => g.type === t && g.ok)), mine.map((g) => `${g.type}:${g.ok ? "verified" : "BAD"}`).join(" "));
// tampered delivery (body changed, same signature) must fail verification
const tampered = captured!.raw.replace(/"amount":"(\d+)"/, (_m, v) => `"amount":"${BigInt(v) * 10n}"`);
const tr = await fetch("http://127.0.0.1:8860/titlo", { method: "POST", body: tampered, headers: { ...captured!.headers, "x-replay": "1", "content-type": "application/json" } });
check("tampered webhook body rejected by signature check", tr.status === 401 && tampered !== captured!.raw);
const wrong = createHmac("sha256", "whsec_wrong").update("x").digest("hex");
check("wrong-secret signature rejected", !verifyWebhook(secret, `t=${Math.floor(Date.now() / 1000)},v1=${wrong}`, captured!.raw));

await api("DELETE", `/webhooks/${wh.id}`, L);
recv.close(); await mcp.close(); await buyerMcp.close();
console.log(fail === 0 ? "PHASE 11 GATE: PASS" : `PHASE 11 GATE: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
