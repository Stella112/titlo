// Titlo MCP server (testnet). Tools call the Titlo REST API and forward the caller's bearer token,
// so access levels (public / buyer / lender) are enforced by the API itself. build spec §6.8.
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { testnetClient, verifyReceipt, VerifyError } from "@titlo/ckb";

export const API_URL = process.env.TITLO_API_URL ?? "http://127.0.0.1:8840/api/v1";
const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "0x + 64 hex chars");
const TESTNET = "Titlo runs on CKB testnet + Fiber testnet only (no real money).";

class ToolError extends Error { constructor(public code: string, message: string, public details?: unknown) { super(message); } }

async function api(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(API_URL + path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.ok && r.headers.get("content-type")?.includes("text/csv")) return r.text();
  const j = (await r.json().catch(() => ({}))) as { error?: { code: string; message: string; details?: unknown } };
  if (!r.ok) throw new ToolError(j.error?.code ?? `http_${r.status}`, j.error?.message ?? r.statusText, j.error?.details);
  return j;
}

/** Paid audit (C40): hands over the invoice or the report. Paying is always the caller's own decision, in their own wallet. */
async function paidAudit(text?: string, hash?: string) {
  if (!text) throw new ToolError("invalid_input", "the paid audit needs the contract text");
  const r = await fetch(API_URL + "/audit", { method: "POST", headers: { "content-type": "application/json", ...(hash ? { "x-titlo-payment-hash": hash } : {}) }, body: JSON.stringify({ text }) });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown> & { error?: { code: string; message: string; details?: unknown } };
  if (r.status === 402) return ok(j, "Not paid. Pay this Fiber testnet invoice from your own wallet, then call again with the same text and payment_hash. The money is taken only when the report is ready.");
  if (!r.ok) throw new ToolError(j.error?.code ?? `http_${r.status}`, j.error?.message ?? r.statusText, j.error?.details);
  return ok(j);
}

const ok = (data: unknown, summary?: string) => ({
  content: [{ type: "text" as const, text: (summary ? summary + "\n\n" : "") + JSON.stringify(data, null, 2) }],
  structuredContent: data as Record<string, unknown>,
});
const fail = (e: unknown) => {
  const err = e instanceof ToolError ? { code: e.code, message: e.message, details: e.details }
    : e instanceof VerifyError ? { code: e.code, message: e.message } : { code: "internal", message: (e as Error).message };
  return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: err }) }] };
};

/** CKB has 8 decimals, tNGN has 2. */
const money = (s: string, currency?: string) => currency === "tNGN" ? `${(Number(BigInt(s)) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} tNGN (testnet)` : `${(Number(BigInt(s)) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 8 })} CKB (testnet)`;
/** For a reply's wording only, so a failed lookup never hides a payment that already went out. */
const amountIn = async (id: string, amount: string) => { try { return money(amount, ((await api("GET", `/agreements/${id}/status`)) as { currency: string }).currency); } catch { return `${amount} base units (testnet)`; } };

/** defaultToken: used by the stdio entry (no HTTP headers); HTTP requests pass their bearer token via authInfo. */
export function buildServer(defaultToken?: string): McpServer {
  const wrap = <A,>(fn: (a: A, token?: string) => Promise<ReturnType<typeof ok>>) =>
    async (a: A, extra: { authInfo?: { token: string } }) => { try { return await fn(a, extra.authInfo?.token ?? defaultToken); } catch (e) { return fail(e); } };
  const s = new McpServer({ name: "titlo", version: "0.1.0" }, {
    instructions: `${TESTNET} Public tools need no token. Buyer tools need the buyer's bearer token (from the agreement share link) or a buyer API key; they never move money — titlo_request_invoice returns an invoice the buyer confirms in the Titlo app. Lender tools need a lender key; money tools (settle/cancel/rebate) are capped per key and audited by the API. Receipts are SHA-256 hash-chain links verifiable against the agreement recorded on CKB.`,
  });

  // ---------- public ----------
  s.registerTool("titlo_verify_receipt", {
    title: "Verify a receipt against CKB",
    description: "Public. Verify an instalment receipt (payment preimage x_j) against the lender-signed agreement recorded on CKB testnet. Uses chain data only. Give agreement_tx, or agreement_id to look the tx up.",
    inputSchema: {
      agreement_tx: hex32.optional().describe("CKB testnet tx hash of the agreement record"),
      agreement_id: hex32.optional().describe("Titlo agreement id (used to find agreement_tx)"),
      receipt: hex32.describe("The receipt: payment preimage x_j"),
      j: z.number().int().min(0).describe("Instalment link index of the receipt"),
      anchors: z.array(z.object({ tx: hex32, salt: hex32 })).max(20).optional(),
      protected_tx: hex32.optional(),
      protected_salt: hex32.optional().describe("Only the buyer has it: ties the private Protected record to this receipt"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async (a: { agreement_tx?: string; agreement_id?: string; receipt: string; j: number; anchors?: { tx: string; salt: string }[]; protected_tx?: string; protected_salt?: string }) => {
    let tx = a.agreement_tx;
    if (!tx && a.agreement_id) tx = ((await api("GET", `/agreements/${a.agreement_id}/onchain`)) as { agreement_tx: string | null }).agreement_tx ?? undefined;
    if (!tx) throw new ToolError("invalid_input", "agreement_tx is required (or an agreement_id whose agreement is recorded on CKB)");
    const r = await verifyReceipt(testnetClient(), { agreementTx: tx, link: a.receipt, j: a.j, anchors: a.anchors, protectedTx: a.protected_tx, protectedSalt: a.protected_salt });
    return ok(r, r.receipt_valid
      ? `VALID: receipt proves ${r.units_proven}/${r.n} instalments; paid ${money(r.total_paid_proven, r.currency)} of ${money(r.hp_price, r.currency)}${r.protected_by_receipt ? "; Protected" : ""}.`
      : `NOT VALID: ${r.reason}`);
  }));

  s.registerTool("titlo_get_agreement", {
    title: "Get agreement", description: "Public. Agreement terms, x0, on-chain references and current status.",
    inputSchema: { agreement_id: hex32 }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { agreement_id: string }) => ok(await api("GET", `/agreements/${a.agreement_id}`))));

  s.registerTool("titlo_get_status", {
    title: "Get payment status", description: "Public. Units paid, total paid, remaining, Protected status, pending holds, on-chain refs.",
    inputSchema: { agreement_id: hex32 }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { agreement_id: string }) => {
    const st = (await api("GET", `/agreements/${a.agreement_id}/status`)) as { units_paid: number; units_total: number; total_paid: string; hp_price: string; protected: boolean; threshold: string; currency: string };
    return ok(st, `${st.units_paid}/${st.units_total} instalments; paid ${money(st.total_paid, st.currency)} of ${money(st.hp_price, st.currency)}; Protected (${st.threshold}): ${st.protected ? "yes" : "no"}.`);
  }));

  s.registerTool("titlo_get_statement", {
    title: "Get statement (s.6 / s.9)", description: "Buyer or lender. Hire-Purchase Act statement signed by the lender's CKB key: s.6 (amount paid, instalments due and unpaid with dates, amount still to become payable), s.9 status (paid or tendered vs the half / three-fifths threshold), s.9(2) sum recoverable, and the receipts as evidence. The Act covers motor vehicles; for most other goods these are progress figures, not legal rights. Facts only, not legal advice.",
    inputSchema: { agreement_id: hex32, language: z.enum(["en", "pcm", "yo", "ha"]).optional().describe("Also return the buyer's letter with the same figures in this language (the signed statement is in English)") }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { agreement_id: string; language?: string }, token) => {
    const st = (await api("GET", `/agreements/${a.agreement_id}/statement`, token)) as Record<string, unknown>;
    if (!a.language) return ok(st);
    const p = (await api("POST", `/agreements/${a.agreement_id}/rights-pack`, token, { language: a.language })) as { documents: { id: string; text: string }[] };
    return ok({ statement: st, letter: p.documents.find((d) => d.id === "letter")?.text });
  }));

  s.registerTool("titlo_check_contract", {
    title: "Check a contract (AI guidance)", description: "Public, advisory. Reads instalment contract text: prices, fees, true total cost, mismatched totals, clauses to question and proposed corrections. Every figure is quoted from the text and the sums are done in code, not by the AI. AI guidance, not legal advice. Nothing is stored.",
    inputSchema: { text: z.string().min(80).max(20_000).optional().describe("The full contract text"), agreement_id: hex32.optional().describe("Or a Titlo agreement to check"),
      paid: z.boolean().optional().describe("Use the paid audit (testnet). Returns a Fiber invoice; this tool never pays it"), payment_hash: hex32.optional().describe("After you paid that invoice: its payment hash, with the same text") }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { text?: string; agreement_id?: string; paid?: boolean; payment_hash?: string }) => a.paid || a.payment_hash ? paidAudit(a.text, a.payment_hash) : ok(await api("POST", "/contracts/check", undefined, a.text ? { text: a.text } : { agreement_id: a.agreement_id }))));

  // ---------- buyer ----------
  s.registerTool("titlo_request_invoice", {
    title: "Request an instalment invoice (buyer)",
    description: "Buyer. Creates a Fiber invoice for N days. Does NOT pay: the buyer confirms and pays it in the Titlo app. Needs the buyer bearer token.",
    inputSchema: { agreement_id: hex32, units: z.number().int().min(1).max(60).describe("Days to pay for") },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, wrap(async (a: { agreement_id: string; units: number }, token) => {
    const inv = (await api("POST", `/agreements/${a.agreement_id}/invoices`, token, { units: a.units })) as { invoice: string; amount: string; units: number };
    return ok({ ...inv, pay_in_app: `https://titlo.xyz/a/${a.agreement_id}/pay`, note: "Not paid. Confirm in the Titlo app." },
      `Invoice for ${inv.units} day(s), ${await amountIn(a.agreement_id, inv.amount)}. Not paid — confirm it in the Titlo app.`);
  }));

  s.registerTool("titlo_request_return", {
    title: "Request a return (buyer)", description: "Buyer. Return the product: cancels pending holds; optional refund of N paid units by keysend (capped at amount paid). Recorded on CKB.",
    inputSchema: { agreement_id: hex32, reason: z.enum(["faulty_product", "cooling_off", "lender_downtime", "other"]), refund_units: z.number().int().min(0).max(2000).default(0) },
    annotations: { destructiveHint: false },
  }, wrap(async (a: { agreement_id: string; reason: string; refund_units: number }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/returns`, token, { reason: a.reason, refund_units: a.refund_units }))));

  s.registerTool("titlo_request_grace", {
    title: "Request grace days (buyer)", description: "Buyer. Sends a grace request (1–3 days, max 3 per agreement) to the lender, who approves or declines it. If approved, the asset controller gets a lender-signed day pass.",
    inputSchema: { agreement_id: hex32, days: z.number().int().min(1).max(3).default(1), reason: z.string().min(1).max(120) },
  }, wrap(async (a: { agreement_id: string; days: number; reason: string }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/grace`, token, { days: a.days, reason: a.reason }))));

  s.registerTool("titlo_share_history", {
    title: "Share payment history (buyer)", description: "Buyer. Makes a link that expires and that the buyer can withdraw. 'summary' shows totals only; 'full' also shows receipts anyone can check against CKB. Ask the buyer before choosing 'full'.",
    inputSchema: { agreement_id: hex32, scope: z.enum(["summary", "full"]).default("summary"), expires_days: z.number().int().min(1).max(90).default(7) }, annotations: { destructiveHint: false },
  }, wrap(async (a: { agreement_id: string; scope: string; expires_days: number }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/share`, token, { scope: a.scope, expires_days: a.expires_days }))));

  s.registerTool("titlo_build_rights_pack", {
    title: "Build a rights pack (buyer)", description: "Buyer. Drafts for a dispute: letter to the lender in English, Pidgin (pcm), Yoruba (yo) or Hausa (ha); section 6 request and draft statement; section 9 status and refund estimate; draft s.84(4) certificate for a person to check and sign. Section 6 and 9 rights are stated only for motor vehicles. Not legal advice.",
    inputSchema: { agreement_id: hex32, language: z.enum(["en", "pcm", "yo", "ha"]).default("en") }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { agreement_id: string; language: string }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/rights-pack`, token, { language: a.language }))));

  // ---------- lender (API enforces per-key caps + audit on money tools) ----------
  const shannons = z.string().regex(/^[0-9]+$/, "whole number in the agreement's base units: CKB 100000000 = 1 CKB, tNGN 100 = 1 tNGN");
  s.registerTool("titlo_create_agreement", {
    title: "Create an agreement (lender)",
    description: "Lender. Creates a hire-purchase agreement (testnet). The hash chain is seeded server-side. Returns the buyer link to share (contains the buyer's token; share only with the buyer). deposit + n × unit_price must equal hp_price.",
    inputSchema: {
      asset_type: z.enum(["bike", "car", "solar", "phone"]), asset_description: z.string().min(1).max(200),
      n: z.number().int().min(1).max(2000).describe("Number of daily instalments"),
      unit_price: shannons, cash_price: shannons, hp_price: shannons, deposit: shannons,
      cooling_off_days: z.number().min(0).max(7).default(7).describe("Cooling-off window from acceptance: payments in it are holds, refunded in full if the product is returned, settled at the window end"),
      currency: z.enum(["CKB", "tNGN"]).default("CKB").describe("Pricing unit: CKB (amounts in shannons) or tNGN (testnet token; amounts in base units, 100 = 1 tNGN)"),
    },
    annotations: { destructiveHint: false, idempotentHint: false },
  }, wrap(async (a: Record<string, unknown>, token) => {
    const ag = (await api("POST", "/agreements", token, a)) as { id: string; x0: string; buyer_token: string };
    const link = `https://titlo.xyz/a/${ag.id}#k=${ag.buyer_token}`;
    return ok({ agreement_id: ag.id, x0: ag.x0, buyer_link: link }, `Agreement ${ag.id} created (testnet). Share the buyer link with the buyer only.`);
  }));

  s.registerTool("titlo_settle_day", {
    title: "Settle a held day (lender)",
    description: "Lender, moves money. Settles the hold invoice for instalment link `day` (the buyer's held payment is collected; the receipt is revealed). Subject to the key's daily cap; audited.",
    inputSchema: { agreement_id: hex32, day: z.number().int().min(1).describe("Link index of the held day (from titlo_get_status holds_pending)") },
    annotations: { destructiveHint: true, idempotentHint: false },
  }, wrap(async (a: { agreement_id: string; day: number }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/holds/${a.day}/settle`, token), `Day ${a.day} settled.`)));

  s.registerTool("titlo_cancel_day", {
    title: "Cancel a held day (lender)",
    description: "Lender, moves money. Cancels the hold for `day`: the held payment is released back to the buyer (e.g. lender-caused downtime). Subject to the key's daily cap; audited.",
    inputSchema: { agreement_id: hex32, day: z.number().int().min(1), reason: z.string().max(120).optional().describe("For example: bike in the workshop") },
    annotations: { destructiveHint: true, idempotentHint: false },
  }, wrap(async (a: { agreement_id: string; day: number; reason?: string }, token) => ok(await api("POST", `/agreements/${a.agreement_id}/holds/${a.day}/cancel`, token, a.reason ? { reason: a.reason } : undefined), `Day ${a.day} cancelled; the held money goes back to the buyer. The buyer's app shows when it has arrived.`)));

  s.registerTool("titlo_send_rebate", {
    title: "Send a rebate to the buyer (lender)",
    description: "Lender, moves money. Keysend rebate (testnet, in the agreement's currency) to the buyer's Fiber node. Capped per call and per day for the calling key; refusals and payments are audited.",
    inputSchema: { agreement_id: hex32, amount: shannons, reason: z.string().min(1).max(60) },
    annotations: { destructiveHint: true, idempotentHint: false },
  }, wrap(async (a: { agreement_id: string; amount: string; reason: string }, token) => {
    const r = (await api("POST", `/agreements/${a.agreement_id}/rebates`, token, { amount: a.amount, reason: a.reason })) as { status: string; amount: string };
    return ok(r, `Rebate ${await amountIn(a.agreement_id, r.amount)}: ${r.status}.`);
  }));

  s.registerTool("titlo_list_arrears", {
    title: "List agreements in arrears (lender)", description: "Lender. Agreements behind schedule (1 instalment per day from acceptance, net of grace days), most behind first, plus grace requests waiting for an answer and returns.",
    inputSchema: { min_days: z.number().int().min(1).max(2000).default(1).describe("Only agreements at least this many days behind") }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { min_days: number }, token) => {
    const r = (await api("GET", `/portfolio/arrears?min_days=${a.min_days ?? 1}`, token)) as { arrears: unknown[] };
    return ok(r, `${r.arrears.length} agreement(s) in arrears.`);
  }));

  s.registerTool("titlo_export_portfolio", {
    title: "Export portfolio with proofs (lender)", description: "Lender. All agreements with totals, on-chain refs and each one's latest receipt (verifiable against x0 on CKB).",
    inputSchema: { format: z.enum(["json", "csv"]).default("json") }, annotations: { readOnlyHint: true },
  }, wrap(async (a: { format: string }, token) => {
    if (a.format === "csv") return ok({ format: "csv", csv: await api("GET", "/portfolio/export?format=csv", token) });
    const r = (await api("GET", "/portfolio/export", token)) as { count: number };
    return ok(r, `${r.count} agreement(s) exported.`);
  }));

  // ---------- resources ----------
  const res = (name: string, suffix: string, path: (id: string) => string, description: string) =>
    s.registerResource(name, new ResourceTemplate(`titlo://agreement/{id}${suffix}`, { list: undefined }), { description, mimeType: "application/json" },
      async (uri, vars, extra) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await api("GET", path(String(vars.id)), (extra as { authInfo?: { token: string } }).authInfo?.token ?? defaultToken), null, 2) }] }));
  res("agreement", "", (id) => `/agreements/${id}`, "Agreement terms and status");
  res("agreement-receipts", "/receipts", (id) => `/agreements/${id}/receipts`, "Payment receipts and credited hash-chain links (private: needs the buyer's or lender's token; review pt 8)");
  res("agreement-statement", "/statement", (id) => `/agreements/${id}/statement`, "Hire-Purchase Act statement (s.6 / s.9); needs the buyer's or lender's token");

  // ---------- prompts ----------
  s.registerPrompt("explain-contract", { title: "Explain my contract", description: "Plain-language explanation of a Titlo agreement", argsSchema: { agreement_id: hex32, language: z.enum(["English", "Pidgin", "Yoruba", "Hausa"]).optional() } },
    (a) => ({ messages: [{ role: "user", content: { type: "text", text: `Use titlo_get_agreement and titlo_get_statement for agreement ${a.agreement_id}. Explain in ${a.language ?? "English"}, in plain words: the cash price vs hire-purchase price and the cost of paying in instalments, how much is paid and left, when I become Protected, and what happens at the last payment. Say it is AI guidance, not legal advice, and that this is a testnet demo.` } }] }));
  s.registerPrompt("prepare-dispute-pack", { title: "Prepare my dispute pack", description: "Gather verified evidence for a dispute", argsSchema: { agreement_id: hex32 } },
    (a) => ({ messages: [{ role: "user", content: { type: "text", text: `For agreement ${a.agreement_id}: call titlo_get_statement, then titlo_verify_receipt on my latest receipt, then titlo_share_history. Summarise what is proven on CKB (payments, Protected status, tenders, returns) as a dispute pack outline. Mark it "AI guidance, not legal advice".` } }] }));
  s.registerPrompt("settle-or-cancel-hold", { title: "Should I settle or cancel today's hold?", description: "Lender decision aid for a pending hold (advisory only)", argsSchema: { agreement_id: hex32 } },
    (a) => ({ messages: [{ role: "user", content: { type: "text", text: `Use titlo_get_status for agreement ${a.agreement_id} and look at holds_pending. Was the asset usable that day? If the downtime was the lender's fault, the hold should be cancelled (automatic refund); otherwise settle. Advisory only — the decision and any money movement stay with the lender.` } }] }));
  return s;
}
