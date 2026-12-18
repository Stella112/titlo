/** Generates docs/openapi.yaml (OpenAPI 3.1) from the same zod schemas the API validates with. JSON is valid YAML 1.2. */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { schemas } from "../src/server.js";

type Access = "public" | "buyer" | "lender";
type Route = { m: "get" | "post" | "delete"; p: string; a: Access; s: string; body?: keyof typeof schemas; d?: string; ok?: number };
const routes: Route[] = [
  { m: "post", p: "/agreements", a: "lender", s: "Create an agreement (hash chain seeded server-side; returns buyer_token once)", body: "createAgreement", ok: 201 },
  { m: "post", p: "/demo/agreements", a: "public", s: "Try the demo: create one small tNGN (testnet) agreement and return its id and buyer_token. Capped per UTC day, per network address, and by a floor on the lender's testnet wallet (limit_exceeded).", body: "demo", ok: 201 },
  { m: "get", p: "/agreements/{id}/credential", a: "buyer", s: "Latest lender-signed device-access credential, issued from the reconciled ledger." },
  { m: "get", p: "/agreements/{id}", a: "public", s: "Agreement terms, x0, status" },
  { m: "get", p: "/agreements/{id}/status", a: "public", s: "Units paid, totals, Protected status, holds" },
  { m: "get", p: "/agreements/{id}/statement", a: "buyer", s: "Hire-Purchase Act statement signed by the lender's CKB key: s.6 (paid / due and unpaid / to become payable), s.9 status (paid or tendered vs threshold), s.9(2) sum recoverable, receipts as evidence." },
  { m: "get", p: "/agreements/{id}/passes", a: "buyer", s: "Lender-signed day passes for payments held in the cooling-off window (the asset runs while money is held)." },
  { m: "get", p: "/agreements/{id}/return/release", a: "buyer", s: "After a return: the co-signed titlo-lock tx (deposit to buyer, title to lender) for the buyer to sign." },
  { m: "post", p: "/agreements/{id}/return/release", a: "buyer", s: "Submit the buyer-signed release tx {tx}; the lender signs and broadcasts it." },
  { m: "post", p: "/statements/verify", a: "public", s: "Check a signed statement: the signature must verify and the signer must be the lender recorded for the agreement." },
  { m: "get", p: "/agreements/{id}/receipts", a: "buyer", s: "Receipts (hash-chain links) with anchors and agreement tx" },
  { m: "get", p: "/agreements/{id}/onchain", a: "public", s: "CKB testnet record tx hashes for the agreement" },
  { m: "get", p: "/agreements/{id}/acceptance-message", a: "public", s: "Exact text the buyer signs with JoyID" },
  { m: "post", p: "/agreements/{id}/accept", a: "buyer", s: "Submit buyer's JoyID signature; writes the agreement cell on CKB", body: "accept", ok: 201 },
  { m: "post", p: "/agreements/{id}/node", a: "buyer", s: "Register the buyer's browser Fiber node pubkey", body: "node" },
  { m: "post", p: "/agreements/{id}/node-funding", a: "buyer", s: "One-time testnet CKB starter funds for the browser node", body: "nodeFunding", ok: 201 },
  { m: "post", p: "/agreements/{id}/invoices", a: "buyer", s: "Create a Fiber invoice for N units (normal or hold). Never pays.", body: "invoice", ok: 201 },
  { m: "post", p: "/agreements/{id}/holds/{day}/settle", a: "lender", s: "Settle a hold invoice (reveal the link)" },
  { m: "post", p: "/agreements/{id}/holds/{day}/cancel", a: "lender", s: "Cancel a hold invoice (the held money goes back to the buyer; confirm recovery). Optional reason.", body: "cancelHold" },
  { m: "post", p: "/agreements/{id}/returns", a: "buyer", s: "Return the product: cancel holds, optional keysend refund; CKB record", body: "ret", ok: 201 },
  { m: "post", p: "/contracts/check", a: "public", s: "AI contract check (advisory, not legal advice). The AI quotes clauses and figures; the server checks every quote against the text and does all sums. Nothing is stored. Rate limited.", body: "contractCheck" },
  { m: "post", p: "/agreements/{id}/attempts", a: "buyer", s: "Record a refused payment attempt as evidence (the buyer's own statement, not payment); CKB record", body: "tender", ok: 201 },
  { m: "get", p: "/agreements/{id}/solar", a: "buyer", s: "Simulated solar device: OpenPAYGO codes issued for payments, and device state" },
  { m: "post", p: "/agreements/{id}/solar/code", a: "buyer", s: "Enter a 9-digit OpenPAYGO code on the simulated device", body: "solarCode" },
  { m: "post", p: "/agreements/{id}/tender", a: "buyer", s: "Older name for /attempts", body: "tender", ok: 201 },
  { m: "post", p: "/agreements/{id}/channel/close", a: "buyer", s: "Lost phone: the hub closes the old channel with its latest state. Signed by the old payment node's key.", body: "closeChannel" },
  { m: "post", p: "/agreements/{id}/grace", a: "buyer", s: "Ask the lender for grace days (1–3, max 3 per agreement). The lender approves or declines.", body: "grace", ok: 201 },
  { m: "post", p: "/agreements/{id}/grace/{gid}/approve", a: "lender", s: "Approve a grace request; signs a day pass" },
  { m: "post", p: "/agreements/{id}/grace/{gid}/decline", a: "lender", s: "Decline a grace request" },
  { m: "post", p: "/agreements/{id}/rights-pack", a: "buyer", s: "Draft letter (en, pcm, yo, ha), s.6 request and statement, s.9 status, draft s.84(4) certificate. Not legal advice.", body: "rightsPack" },
  { m: "post", p: "/agreements/{id}/disputes", a: "buyer", s: "Open a dispute: a salted hash of the reason is written on CKB", body: "dispute", ok: 201 },
  { m: "post", p: "/agreements/{id}/assist", a: "buyer", s: "AI wording of computed facts (advisory). Every number in the reply is checked against the facts.", body: "assist" },
  { m: "post", p: "/agreements/{id}/risk", a: "lender", s: "AI wording of the verified repayment record (advisory, no score)", body: "risk" },
  { m: "get", p: "/agreements/{id}/shares", a: "buyer", s: "Share links that still work" },
  { m: "delete", p: "/agreements/{id}/shares/{sid}", a: "buyer", s: "Withdraw a share link" },
  { m: "post", p: "/shared", a: "public", s: "Open a shared history with the token from the buyer's link", body: "openShare" },
  { m: "get", p: "/invoices/{hash}", a: "public", s: "State and amount of an invoice someone else may pay" },
  { m: "post", p: "/agent/pay", a: "public", s: "Simulated POS agent: pretend cash, real Fiber testnet payment. Demo invoices only.", body: "agentPay" },
  { m: "get", p: "/schemes/{scheme}/summary", a: "public", s: "Totals for a union or scheme. demo-riders is public; others need the scheme token." },
  { m: "post", p: "/agreements/{id}/share", a: "buyer", s: "Make a history link that expires (summary or full)", body: "share" },
  { m: "post", p: "/agreements/{id}/anchor", a: "lender", s: "Write an anchor cell H(x_j‖salt) for the latest link", ok: 201 },
  { m: "post", p: "/verify", a: "public", s: "Verify a receipt against the API's stored x0", body: "verify" },
  { m: "post", p: "/verify/chain", a: "public", s: "Verify a receipt against the agreement recorded on CKB testnet", body: "verifyChain" },
  { m: "post", p: "/audit", a: "public", s: "Paid contract audit, one Fiber payment per result (testnet). Without X-Titlo-Payment-Hash: HTTP 402 with { invoice, payment_hash, amount, currency, expires_at, agreement_ref, document_hash }. Pay, then repeat the same request with that header. The money is held and taken only when the report is ready; otherwise it is cancelled and 422 audit_failed is returned.", body: "paidAudit" },
  { m: "get", p: "/agreements/{id}/watchtower", a: "buyer", s: "Private watchtower address for the buyer's browser node (?watch_id=64 hex characters)" },
  { m: "get", p: "/agreements/{id}/meter", a: "buyer", s: "Usage batches and the price per unit (simulated meter). Never counts toward ownership." },
  { m: "post", p: "/agreements/{id}/meter", a: "buyer", s: "Buy a batch of usage units. root commits to the customer's own spending chain. Returns a hold invoice.", body: "buyUnits", ok: 201 },
  { m: "get", p: "/agreements/{id}/meter/{sid}", a: "buyer", s: "One batch; once the payment settled, the provider-signed session for the meter" },
  { m: "post", p: "/agreements/{id}/meter/{sid}/usage", a: "buyer", s: "Report usage up to unit k with the link the customer released. No money moves.", body: "usage" },
  { m: "get", p: "/agreements/{id}/care", a: "buyer", s: "Care plans and the state of each step" },
  { m: "post", p: "/agreements/{id}/care", a: "lender", s: "Offer a care plan of 1 to 6 steps", body: "care", ok: 201 },
  { m: "post", p: "/agreements/{id}/care/{oid}/steps/{n}/invoice", a: "buyer", s: "Hold invoice for one step, with its own payment hash. Steps go in order; at most 2 are held at once.", ok: 201 },
  { m: "post", p: "/agreements/{id}/care/{oid}/steps/{n}/settle", a: "lender", s: "The step was done: take the held payment (per-key caps; audited)" },
  { m: "post", p: "/agreements/{id}/care/{oid}/steps/{n}/cancel", a: "lender", s: "The step was not done: release the held payment (per-key caps; audited)", body: "cancelHold" },
  { m: "post", p: "/sign-in/message", a: "public", s: "One-time text to sign in with a passkey (5 minutes)" },
  { m: "post", p: "/sign-in", a: "public", s: "Find the agreements accepted with this passkey; returns a 90-day buyer key for each", body: "signIn" },
  { m: "get", p: "/hub", a: "public", s: "Hub WSS multiaddr and hop hints for browser nodes" },
  { m: "post", p: "/agreements/{id}/release", a: "public", s: "Release title Spore + deposit to the buyer with the final receipt x_N (enforced by titlo-lock on CKB)", body: "release" },
  { m: "post", p: "/agreements/{id}/rebates", a: "lender", s: "Keysend rebate to the buyer (per-key caps; audited)", body: "rebate", ok: 201 },
  { m: "get", p: "/portfolio/arrears", a: "lender", s: "Agreements behind schedule (?min_days=), grace requests to answer, and returns" },
  { m: "get", p: "/portfolio/export", a: "lender", s: "Portfolio with proofs (JSON, or CSV with ?format=csv)" },
  { m: "get", p: "/lender/usage", a: "lender", s: "Calling key's caps and today's usage" },
  { m: "get", p: "/lender/channel-risk", a: "lender", s: "Channel room, held payments and how close they are to expiring (C26, C32)" },
  { m: "get", p: "/lender/audit", a: "lender", s: "Audit log of lender money actions (incl. refusals)" },
  { m: "post", p: "/webhooks", a: "lender", s: "Register an HMAC-signed webhook (secret returned once)", body: "webhook", ok: 201 },
  { m: "get", p: "/webhooks", a: "lender", s: "List webhooks and recent deliveries" },
  { m: "delete", p: "/webhooks/{wid}", a: "lender", s: "Remove a webhook" },
];

const js = (k: keyof typeof schemas) => z.toJSONSchema(schemas[k], { io: "input", unrepresentable: "any", target: "draft-2020-12" });
const errorEnv = { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: {
  code: { type: "string", examples: ["invalid_input", "not_found", "not_authorised", "invoice_exists", "hold_expired", "limit_exceeded"] },
  message: { type: "string" }, details: {} } } } };
const hex32 = { type: "string", pattern: "^0x[0-9a-fA-F]{64}$" };

const paths: Record<string, Record<string, unknown>> = {};
for (const r of routes) {
  const params = [
    ...(r.p.includes("{id}") ? [{ name: "id", in: "path", required: true, schema: hex32, description: "Agreement id" }] : []),
    ...["gid", "sid", "hash", "scheme", "oid", "n"].filter((x) => r.p.includes(`{${x}}`)).map((x) => ({ name: x, in: "path", required: true, schema: { type: "string" } })),
    ...(r.p === "/audit" ? [{ name: "X-Titlo-Payment-Hash", in: "header", required: false, schema: hex32, description: "Payment hash of the invoice you paid" }] : []),
    ...(r.p.includes("{wid}") ? [{ name: "wid", in: "path", required: true, schema: { type: "string" } }] : []),
    ...(r.p.includes("{day}") ? [{ name: "day", in: "path", required: true, schema: { type: "integer", minimum: 1 } }] : []),
  ];
  (paths[r.p] ??= {})[r.m] = {
    summary: r.s, tags: [r.a], "x-access": r.a,
    ...(r.a === "public" ? { security: [] } : { security: [{ bearer: [] }] }),
    ...(params.length ? { parameters: params } : {}),
    ...(r.body ? { requestBody: { required: true, content: { "application/json": { schema: js(r.body) } } } } : {}),
    responses: {
      [String(r.ok ?? 200)]: { description: "OK", content: { "application/json": { schema: { type: "object" } } } },
      "4XX": { description: "Error envelope", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    },
  };
}
const doc = {
  openapi: "3.1.0",
  info: { title: "Titlo REST API (testnet)", version: "0.1.0", description: "CKB testnet + Fiber testnet only. No real money. Amounts are shannons (1 CKB = 100000000) as decimal strings. Buyer routes accept the per-agreement buyer token or a buyer API key; lender routes need the lender key. Generated from the API's zod schemas by services/api/scripts/gen-openapi.ts." },
  servers: [{ url: "https://titlo.xyz/api/v1" }],
  components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } }, schemas: { Error: errorEnv } },
  paths,
};
writeFileSync(new URL("../../../docs/openapi.yaml", import.meta.url), "# OpenAPI 3.1 (JSON is valid YAML 1.2). Generated — do not edit; run: pnpm --filter @titlo/api exec tsx scripts/gen-openapi.ts\n" + JSON.stringify(doc, null, 2) + "\n");
console.log(`wrote docs/openapi.yaml: ${routes.length} operations`);
