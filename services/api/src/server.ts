import { createHash, createHmac } from "node:crypto";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { verifyLink } from "@titlo/core";
import { verifyStatement } from "@titlo/ckb";
import { clientAddress } from "./demo.js";
import { BUYER_TOPICS } from "./assist.js";
import { LANG_NAME, LANGUAGES } from "./rights.js";
import { MAX_CONTRACT_CHARS, type ContractAuditor } from "./ai.js";
import { ApiError, toEnvelope } from "./errors.js";
import { DEMO_SCHEME, type TitloService } from "./service.js";
import type { Audit, LenderKey } from "./audit.js";
import { EVENT_TYPES, type Webhooks } from "./webhooks.js";

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "0x-prefixed 32-byte hex").transform((s) => s.toLowerCase() as `0x${string}`);
const amount = z.union([z.string().regex(/^[0-9]+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v));
const pubkey = z.string().regex(/^0[23][0-9a-fA-F]{64}$/, "33-byte compressed secp256k1 pubkey hex (no 0x)");

export const schemas = {
  createAgreement: z.object({
    asset_type: z.enum(["bike", "car", "solar", "phone"]),
    asset_description: z.string().min(1).max(200),
    n: z.number().int().min(1).max(2000),
    unit_price: amount,
    cash_price: amount,
    hp_price: amount,
    deposit: amount,
    buyer_pubkey: pubkey.optional(),
    buyer_lock_hash: hex32.optional(),
    /** Pricing unit. CKB = shannons (default). tNGN = tNGN (testnet xUDT) base units, 100 = 1 tNGN. */
    currency: z.enum(["CKB", "tNGN"]).default("CKB"),
    /** Cooling-off window (days from acceptance; payments in it are holds). 0 disables it. Decimals allowed for demos. */
    cooling_off_days: z.number().min(0).max(7).default(7),
    /** Union or government scheme (it sees totals only). */
    scheme_id: z.string().regex(/^[a-z0-9-]{3,40}$/).optional(),
  }),
  accept: z.object({ address: z.string().min(10).max(200), signature: z.string().min(2).max(4000), identity: z.string().min(2).max(2000), sign_type: z.string().min(1).max(40) }),
  node: z.object({ node_pubkey: pubkey }),
  closeChannel: z.object({ channel_id: z.string().regex(/^0x[0-9a-fA-F]{64}$/), at: z.string().datetime(), signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) }),
  nodeFunding: z.object({ address: z.string().min(10).max(200) }),
  grace: z.object({ days: z.number().int().min(1).max(3).default(1), reason: z.string().min(1).max(120) }),
  invoice: z.object({ units: z.number().int().min(1).max(2000).default(1), kind: z.enum(["normal", "hold"]).default("normal"), hold_seconds: z.number().int().min(60).max(14 * 86400).optional() }),
  ret: z.object({ reason: z.enum(["faulty_product", "cooling_off", "lender_downtime", "other"]), refund_units: z.number().int().min(0).max(2000).optional() }),
  tender: z.object({ amount, method: z.enum(["fiber", "cash", "bank_transfer", "agent"]), note: z.string().max(500).optional() }),
  verify: z.object({ agreement_id: hex32, link: hex32, j: z.number().int().min(0) }),
  release: z.object({ link: hex32.optional() }),
  verifyChain: z.object({ agreement_tx: hex32, link: hex32, j: z.number().int().min(0), anchors: z.array(z.object({ tx: hex32, salt: hex32 })).max(20).optional(), protected_tx: hex32.optional(), protected_salt: hex32.optional() }),
  rebate: z.object({ amount, reason: z.string().min(1).max(60) }),
  webhook: z.object({ url: z.string().url().max(500), events: z.array(z.enum(EVENT_TYPES)).max(20).optional() }),
  holdParams: z.object({ id: hex32, day: z.coerce.number().int().min(1) }),
  demo: z.object({ asset: z.enum(["bike", "solar"]).default("bike") }),
  solarCode: z.object({ code: z.string().trim().min(1).max(20) }),
  contractCheck: z.union([z.object({ text: z.string().min(80, "paste the whole contract").max(MAX_CONTRACT_CHARS) }), z.object({ agreement_id: hex32 })]),
  rightsPack: z.object({ language: z.enum(LANGUAGES).default("en") }),
  dispute: z.object({ reason: z.string().trim().min(5).max(500) }),
  assist: z.object({ topic: z.enum(BUYER_TOPICS), language: z.enum(LANGUAGES).default("en"), earnings_per_day: amount.optional(), costs_per_day: amount.optional(), days: z.number().int().min(1).max(3).optional(), reason: z.string().trim().max(200).optional() }),
  risk: z.object({ language: z.enum(LANGUAGES).default("en") }),
  cancelHold: z.object({ reason: z.string().trim().max(120).optional() }),
  arrearsQuery: z.object({ min_days: z.coerce.number().int().min(1).max(2000).default(1) }),
  share: z.object({ scope: z.enum(["summary", "full"]).default("summary"), expires_days: z.number().int().min(1).max(90).default(7) }),
  openShare: z.object({ token: z.string().regex(/^[0-9a-f]{48}$/) }),
  shareParams: z.object({ id: hex32, sid: z.string().uuid() }),
  graceParams: z.object({ id: hex32, gid: z.string().uuid() }),
  hashParam: z.object({ hash: hex32 }),
  signIn: z.object({ message: z.string().max(400), signature: z.string().max(10_000), identity: z.string().max(2000), sign_type: z.string().max(40) }),
  watchQuery: z.object({ watch_id: z.string().regex(/^[0-9a-f]{64}$/) }),
  /** Paid audit: the contract as text, or a text file as base64. */
  paidAudit: z.object({ text: z.string().min(1).max(100_000).optional(), file_base64: z.string().min(4).max(200_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(), currency: z.enum(["CKB", "tNGN"]).default("CKB") }).refine((b) => !!b.text !== !!b.file_base64, "send either text or file_base64"),
  buyUnits: z.object({ session_id: hex32, root: hex32, units: z.number().int().min(1).max(500) }),
  usage: z.object({ k: z.number().int().min(1).max(500), link: hex32 }),
  meterParams: z.object({ id: hex32, sid: hex32 }),
  care: z.object({ title: z.string().trim().min(3).max(80), step_hours: z.number().int().min(1).max(24).default(6), steps: z.array(z.object({ label: z.string().trim().min(2).max(80), amount })).min(1).max(6) }),
  careParams: z.object({ id: hex32, oid: z.string().uuid(), n: z.coerce.number().int().min(1).max(6) }),
  agentPay: z.object({ payment_hash: hex32 }),
  schemeParam: z.object({ sid: z.string().regex(/^[a-z0-9-]{3,40}$/) }),
  idParam: z.object({ id: hex32 }),
};

type Role = "public" | "buyer" | "lender";

export function buildServer(svc: TitloService, tokens: { buyer: string; scheme?: string }, audit: Audit, webhooks: Webhooks, auditor?: ContractAuditor) {
  const app = Fastify({ logger: { level: "info", redact: ["req.headers.authorization"] } });

  /** A demo visitor's lender key works only on its own agreement, and on the few list routes that filter by it. */
  const lenderKey = (tok: string, id: string | undefined, listRoute = false): LenderKey | undefined => {
    const k = audit.keyFor(tok) ?? (tok ? svc.demoLenderKey(tok) : undefined);
    return !k?.only || k.only === id || (!id && listRoute) ? k : undefined;
  };
  const demoOk = { config: { demoKeyOk: true } };

  const auth = (role: Role) => async (req: FastifyRequest) => {
    if (role === "public") return;
    const h = req.headers.authorization ?? "";
    const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
    const id = (req.params as { id?: string } | undefined)?.id?.toLowerCase();
    const lk = lenderKey(tok, id, !!(req.routeOptions.config as { demoKeyOk?: boolean }).demoKeyOk);
    if (lk) (req as FastifyRequest & { lenderKey?: LenderKey }).lenderKey = lk;
    const ok = role === "lender" ? !!lk
      : tok === tokens.buyer || !!lk || (!!id && svc.buyerTokenOk(id, tok));
    if (!ok) throw new ApiError("not_authorised", `${role} bearer token required`);
  };
  const parse = <T extends z.ZodTypeAny>(s: T, v: unknown): z.infer<T> => {
    const r = s.safeParse(v ?? {});
    if (!r.success) throw new ApiError("invalid_input", "request validation failed", r.error.issues);
    return r.data;
  };

  app.setErrorHandler((err, _req, reply: FastifyReply) => {
    const { status, body } = toEnvelope(err);
    if (status >= 500) app.log.error(err);
    reply.status(status).send(body);
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: "not_found", message: "route not found" } }));

  const P = "/api/v1";
  const side = () => { if (!svc.side) throw new ApiError("not_found", "this is switched off"); return svc.side; };
  /** Sharing, disputes and personal AI help belong to the buyer: a lender key is not enough. */
  const buyerOnly = (req: FastifyRequest) => {
    const { id } = parse(schemas.idParam, req.params), tok = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (tok !== tokens.buyer && !svc.buyerTokenOk(id, tok)) throw new ApiError("not_authorised", "only the buyer can do this");
    return id;
  };
  const keyOf = (req: FastifyRequest) => {
    const k = (req as FastifyRequest & { lenderKey?: LenderKey }).lenderKey;
    if (!k) throw new ApiError("not_authorised", "lender key required");
    return k;
  };
  // Repeat-safe writes: the same Idempotency-Key from the same caller gets the first reply again, and nothing runs twice.
  type Idem = { key: string; bodyHash: string; done: () => void };
  const busyKeys = new Map<string, Promise<void>>();
  const idemOf = new WeakMap<FastifyRequest, Idem>();
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  app.addHook("preHandler", async (req, reply) => {
    const k = req.headers["idempotency-key"];
    if (k === undefined || (req.method !== "POST" && req.method !== "DELETE")) return;
    if (typeof k !== "string" || !/^[\w-]{8,100}$/.test(k)) throw new ApiError("invalid_input", "Idempotency-Key must be 8 to 100 letters, digits, - or _");
    const key = sha(`${req.headers.authorization ?? clientAddress(req.headers["x-forwarded-for"], req.ip)}|${req.method}|${req.url}|${k}`), bodyHash = sha(JSON.stringify(req.body ?? null));
    while (busyKeys.has(key)) await busyKeys.get(key);
    const hit = svc.replies.idemGet(key);
    if (hit) {
      if (hit.bodyHash !== bodyHash) throw new ApiError("invalid_input", "this Idempotency-Key was already used with a different request");
      return reply.status(hit.status).header("idempotent-replay", "true").type("application/json; charset=utf-8").send(svc.replies.decryptText(hit.enc));
    }
    let done = () => {};
    busyKeys.set(key, new Promise<void>((r) => { done = () => { busyKeys.delete(key); r(); }; }));
    idemOf.set(req, { key, bodyHash, done });
  });
  app.addHook("onSend", async (req, reply, payload) => {
    const i = idemOf.get(req);
    if (i && reply.statusCode < 400 && typeof payload === "string") await svc.replies.idemPut(i.key, { at: Date.now(), bodyHash: i.bodyHash, status: reply.statusCode, enc: svc.replies.encryptText(payload) });
    i?.done();
    return payload;
  });
  app.addHook("onRequestAbort", async (req) => { idemOf.get(req)?.done(); });

  app.get("/healthz", async () => ({ ok: true, network: "testnet" }));

  app.post(`${P}/agreements`, { preHandler: auth("lender") }, async (req, reply) => {
    const b = parse(schemas.createAgreement, req.body);
    const a = await svc.createAgreement({
      assetType: b.asset_type, assetDescription: b.asset_description, n: b.n, unitPrice: b.unit_price,
      cashPrice: b.cash_price, hpPrice: b.hp_price, deposit: b.deposit, buyerPubkey: b.buyer_pubkey, buyerLockHash: b.buyer_lock_hash, schemeId: b.scheme_id, currency: b.currency, coolingOffDays: b.cooling_off_days,
    });
    reply.status(201);
    // buyer_token is returned once, for the share link /a/<id>#k=<token>; only its hash is stored.
    return { ...svc.privateView(a), buyer_token: a.buyerToken };
  });
  // Public, advisory: reads a contract the visitor pastes. Nothing is stored; it cannot touch agreements or money.
  app.post(`${P}/contracts/check`, { preHandler: auth("public") }, async (req, reply) => {
    const b = parse(schemas.contractCheck, req.body);
    if (!auditor) throw new ApiError("not_found", "the contract checker is switched off");
    reply.header("cache-control", "no-store");
    return auditor.audit("text" in b ? b.text : svc.contractText(b.agreement_id), clientAddress(req.headers["x-forwarded-for"], req.ip));
  });
  // Pay per result (C40): 402 with a hold invoice, then the same request with X-Titlo-Payment-Hash. Settled only when the report is ready.
  app.post(`${P}/audit`, { preHandler: auth("public") }, async (req, reply) => {
    const b = parse(schemas.paidAudit, req.body), h = req.headers["x-titlo-payment-hash"];
    reply.header("cache-control", "no-store");
    return side().paidAudit({ document: b.text !== undefined ? Buffer.from(b.text, "utf8") : Buffer.from(b.file_base64!, "base64"), currency: b.currency,
      paymentHash: h === undefined ? undefined : parse(schemas.hashParam, { hash: h }).hash, address: clientAddress(req.headers["x-forwarded-for"], req.ip) });
  });
  // Sign in with the passkey that accepted the agreements, to see them on another phone.
  app.post(`${P}/sign-in/message`, { preHandler: auth("public") }, async () => svc.signInText());
  app.post(`${P}/sign-in`, { preHandler: auth("public") }, async (req, reply) => {
    const b = parse(schemas.signIn, req.body); reply.header("cache-control", "no-store");
    return svc.signIn({ message: b.message, signature: b.signature, identity: b.identity, signType: b.sign_type });
  });
  /** The phone's private address on the watchtower (infra/access/watchgate.mjs). */
  app.get(`${P}/agreements/:id/watchtower`, { preHandler: auth("buyer") }, async (req, reply) => {
    parse(schemas.idParam, req.params);
    const { watch_id } = parse(schemas.watchQuery, req.query), key = process.env.WATCH_SECRET, base = process.env.WATCH_WSS_BASE;
    if (!key || !base) throw new ApiError("not_found", "no watchtower on this server");
    reply.header("cache-control", "no-store");
    return { url: `${base}/watch/${watch_id}/${createHmac("sha256", key).update(`titlo-watch-v1:${watch_id}`).digest("hex")}` };
  });
  // Usage batches (C34) and care steps (C35): separate from the instalments, never counted toward ownership.
  app.get(`${P}/agreements/:id/meter`, { preHandler: auth("buyer") }, async (req) => side().meters(svc.agreement(parse(schemas.idParam, req.params).id)));
  app.post(`${P}/agreements/:id/meter`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params), b = parse(schemas.buyUnits, req.body);
    reply.status(201);
    return side().locks.run(`meter:${id}`, () => side().buyUnits(svc.agreement(id), b));
  });
  app.get(`${P}/agreements/:id/meter/:sid`, { preHandler: auth("buyer") }, async (req) => { const { id, sid } = parse(schemas.meterParams, req.params); return side().batch(svc.agreement(id), sid); });
  app.post(`${P}/agreements/:id/meter/:sid/usage`, { preHandler: auth("buyer") }, async (req) => { const { id, sid } = parse(schemas.meterParams, req.params), b = parse(schemas.usage, req.body); return side().reportUsage(svc.agreement(id), sid, b.k, b.link); });
  app.get(`${P}/agreements/:id/care`, { preHandler: auth("buyer") }, async (req) => side().care(svc.agreement(parse(schemas.idParam, req.params).id)));
  app.post(`${P}/agreements/:id/care`, { preHandler: auth("lender"), config: { demoKeyOk: true } }, async (req, reply) => { const { id } = parse(schemas.idParam, req.params), b = parse(schemas.care, req.body); reply.status(201); return side().createCare(svc.agreement(id), b); });
  app.post(`${P}/agreements/:id/care/:oid/steps/:n/invoice`, { preHandler: auth("buyer") }, async (req, reply) => { const { id, oid, n } = parse(schemas.careParams, req.params); reply.status(201); return side().careInvoice(svc.agreement(id), oid, n); });
  for (const what of ["settle", "cancel"] as const)
    app.post(`${P}/agreements/:id/care/:oid/steps/:n/${what}`, { preHandler: auth("lender"), config: { demoKeyOk: true } }, async (req) => {
      const { id, oid, n } = parse(schemas.careParams, req.params), { reason } = parse(schemas.cancelHold, req.body), a = svc.agreement(id);
      return audit.run(keyOf(req), what === "settle" ? "hold.settle" : "hold.cancel", id, side().careAmount(a, oid, n), () => side().decideCare(a, oid, n, what === "settle", reason));
    });
  // Public: one fresh testnet demo agreement per click, capped per day, per address and by the wallet floor (demo.ts).
  app.post(`${P}/demo/agreements`, { preHandler: auth("public") }, async (req, reply) => {
    const { asset } = parse(schemas.demo, req.body);
    const d = await svc.createDemo(clientAddress(req.headers["x-forwarded-for"], req.ip), asset);
    reply.status(201).header("cache-control", "no-store");
    return d;
  });
  app.get(`${P}/agreements/:id/acceptance-message`, { preHandler: auth("public") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    return { agreement_id: id, message: svc.acceptanceText(id) };
  });
  app.post(`${P}/agreements/:id/accept`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.accept, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.accept(id, { address: b.address, signature: b.signature, identity: b.identity, signType: b.sign_type }));
  });
  app.post(`${P}/agreements/:id/node`, { preHandler: auth("buyer") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    return svc.registerNode(id, parse(schemas.node, req.body).node_pubkey);
  });
  app.post(`${P}/agreements/:id/node-funding`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    reply.status(201);
    return svc.locks.run(id, () => svc.fundNode(id, parse(schemas.nodeFunding, req.body).address));
  });
  app.post(`${P}/agreements/:id/channel/close`, { preHandler: auth("buyer") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    return svc.locks.run(id, () => svc.closeOldChannel(id, parse(schemas.closeChannel, req.body)));
  });
  app.post(`${P}/agreements/:id/grace`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.grace, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.requestGrace(id, b.days, b.reason));
  });
  app.post(`${P}/statements/verify`, { preHandler: auth("public") }, async (req) => {
    // The signer must be the lender recorded for this agreement (not whatever key the statement names).
    const b = req.body as { lender_sig?: unknown; agreement?: { id?: string } } | undefined;
    if (!b || typeof b !== "object" || typeof b.agreement?.id !== "string") throw new ApiError("invalid_input", "body must be a signed statement");
    const lenderPubkey = (svc.publicViewById(b.agreement.id) as { lenderCkbPubkey: string }).lenderCkbPubkey;
    return { ...(await verifyStatement(b as any, lenderPubkey)), lender_pubkey: lenderPubkey };
  });
  app.get(`${P}/agreements/:id/statement`, { preHandler: auth("buyer") }, async (req) => svc.statement(parse(schemas.idParam, req.params).id));
  // Sharing is the buyer's choice: a link that expires, shows a summary unless the buyer picks "full", and can be withdrawn.
  app.post(`${P}/agreements/:id/share`, { preHandler: auth("buyer") }, async (req, reply) => {
    const b = parse(schemas.share, req.body);
    reply.header("cache-control", "no-store");
    return svc.createShare(buyerOnly(req), b.scope, b.expires_days);
  });
  app.get(`${P}/agreements/:id/shares`, { preHandler: auth("buyer") }, async (req) => svc.shares(buyerOnly(req)));
  app.delete(`${P}/agreements/:id/shares/:sid`, { preHandler: auth("buyer") }, async (req) => { buyerOnly(req); const { id, sid } = parse(schemas.shareParams, req.params); return svc.revokeShare(id, sid); });
  app.post(`${P}/shared`, { preHandler: auth("public") }, async (req, reply) => { reply.header("cache-control", "no-store"); return svc.openShare(parse(schemas.openShare, req.body).token); });

  app.post(`${P}/agreements/:id/rights-pack`, { preHandler: auth("buyer") }, async (req, reply) => {
    reply.header("cache-control", "no-store");
    return svc.rightsPack(parse(schemas.idParam, req.params).id, parse(schemas.rightsPack, req.body).language);
  });
  app.post(`${P}/agreements/:id/disputes`, { preHandler: auth("buyer") }, async (req, reply) => {
    const id = buyerOnly(req), b = parse(schemas.dispute, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.openDispute(id, b.reason));
  });
  const ai = () => { if (!auditor) throw new ApiError("not_found", "the AI helper is switched off"); return auditor; };
  app.post(`${P}/agreements/:id/assist`, { preHandler: auth("buyer") }, async (req, reply) => {
    const id = buyerOnly(req), b = parse(schemas.assist, req.body);
    reply.header("cache-control", "no-store");
    const facts = await svc.assistFacts(id, b.topic, { earnings: b.earnings_per_day, costs: b.costs_per_day, days: b.days, reason: b.reason });
    return ai().write(b.topic, facts, LANG_NAME[b.language], clientAddress(req.headers["x-forwarded-for"], req.ip));
  });
  app.post(`${P}/agreements/:id/risk`, { preHandler: auth("lender") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params), b = parse(schemas.risk, req.body);
    reply.header("cache-control", "no-store");
    return ai().write("lender_risk", await svc.assistFacts(id, "lender_risk", {}), LANG_NAME[b.language], clientAddress(req.headers["x-forwarded-for"], req.ip));
  });
  for (const decision of ["approve", "decline"] as const)
    app.post(`${P}/agreements/:id/grace/:gid/${decision}`, { preHandler: auth("lender") }, async (req) => {
      const { id, gid } = parse(schemas.graceParams, req.params);
      return svc.locks.run(id, () => svc.decideGrace(id, gid, decision === "approve"));
    });

  // Someone else pays: the payment hash comes from the invoice the buyer shared.
  app.get(`${P}/invoices/:hash`, { preHandler: auth("public") }, async (req) => svc.invoiceView(parse(schemas.hashParam, req.params).hash));
  app.post(`${P}/agent/pay`, { preHandler: auth("public") }, async (req) => svc.agentPay(parse(schemas.agentPay, req.body).payment_hash));

  app.get(`${P}/schemes/:sid/summary`, { preHandler: auth("public") }, async (req) => {
    const { sid } = parse(schemas.schemeParam, req.params);
    const tok = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (sid !== DEMO_SCHEME && !audit.keyFor(tok) && !(tokens.scheme && tok === tokens.scheme)) throw new ApiError("not_authorised", "scheme token required");
    return svc.schemeSummary(sid);
  });
  // Public: the chain (titlo-lock) only accepts the true x_N and only pays out to the buyer's lock.
  app.post(`${P}/agreements/:id/release`, { preHandler: auth("public") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    return svc.releaseTitle(id, parse(schemas.release, req.body).link);
  });
  app.get(`${P}/hub`, { preHandler: auth("public") }, async () => svc.hubInfo());

  app.get(`${P}/agreements/:id`, { preHandler: auth("public") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    const st = svc.status(id); // throws not_found
    // Buyer (link token) and lender see the full record; everyone else only terms, progress and on-chain refs.
    const h = req.headers.authorization ?? "";
    const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
    const privileged = !!tok && (tok === tokens.buyer || !!lenderKey(tok, id) || svc.buyerTokenOk(id, tok));
    return { ...(privileged ? svc.privateViewById(id) : svc.publicViewById(id)), status: st, view: privileged ? "private" : "public" };
  });
  app.get(`${P}/agreements/:id/status`, { preHandler: auth("public") }, async (req) => svc.status(parse(schemas.idParam, req.params).id));
  app.get(`${P}/agreements/:id/credential`, { preHandler: auth("buyer") }, async (req) => svc.credential(parse(schemas.idParam, req.params).id));
  app.get(`${P}/agreements/:id/receipts`, { preHandler: auth("buyer") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    return { receipts: svc.receipts(id), ...(await svc.receiptLog(id)) };
  });

  app.post(`${P}/agreements/:id/invoices`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.invoice, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.requestInvoice(id, b.units, b.kind, b.hold_seconds));
  });
  app.post(`${P}/agreements/:id/holds/:day/settle`, { preHandler: auth("lender") }, async (req) => {
    const { id, day } = parse(schemas.holdParams, req.params);
    return audit.run(keyOf(req), "hold.settle", id, svc.holdAmount(id, day), () => svc.settleHold(id, day));
  });
  app.post(`${P}/agreements/:id/holds/:day/cancel`, { preHandler: auth("lender") }, async (req) => {
    const { id, day } = parse(schemas.holdParams, req.params);
    const { reason } = parse(schemas.cancelHold, req.body);
    return audit.run(keyOf(req), "hold.cancel", id, svc.holdAmount(id, day), () => svc.cancelHold(id, day, reason ? `lender_cancel: ${reason}` : undefined));
  });
  app.post(`${P}/agreements/:id/rebates`, { preHandler: auth("lender") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.rebate, req.body);
    const out = await audit.run(keyOf(req), "rebate.send", id, b.amount, () => svc.sendRebate(id, b.amount, b.reason));
    reply.status(201);
    return out;
  });
  app.get(`${P}/portfolio/arrears`, { ...demoOk, preHandler: auth("lender") }, async (req) => {
    const { min_days } = parse(schemas.arrearsQuery, req.query), mine = (x: { agreement_id: string }) => !keyOf(req).only || x.agreement_id === keyOf(req).only;
    const rows = svc.portfolio().agreements.filter(mine);
    return { arrears: svc.listArrears(min_days).filter(mine), grace_requests: rows.flatMap((r) => r.grace_requests.map((g) => ({ agreement_id: r.agreement_id, ...g }))),
      returns: rows.filter((r) => r.returned_at).map((r) => ({ agreement_id: r.agreement_id, returned_at: r.returned_at })) };
  });
  app.get(`${P}/portfolio/export`, { ...demoOk, preHandler: auth("lender") }, async (req, reply) => {
    const out = svc.portfolio(), only = keyOf(req).only;
    if (only) { out.agreements = out.agreements.filter((x) => x.agreement_id === only); out.count = out.agreements.length; }
    if ((req.query as { format?: string }).format !== "csv") return out;
    const cols = ["agreement_id", "asset_type", "n", "units_paid", "total_paid", "remaining", "protected", "completed", "arrears_units", "x0", "agreement_tx", "protected_tx", "title_spore", "title_release_tx"] as const;
    const rows = out.agreements.map((r) => [...cols.map((c) => String(r[c] ?? "")), r.latest_receipt?.j ?? "", r.latest_receipt?.link ?? ""].join(","));
    reply.header("content-type", "text/csv; charset=utf-8");
    return [[...cols, "latest_j", "latest_receipt"].join(","), ...rows].join("\n") + "\n";
  });
  app.get(`${P}/lender/usage`, { preHandler: auth("lender") }, async (req) => audit.usage(keyOf(req)));
  app.get(`${P}/lender/channel-risk`, { preHandler: auth("lender") }, async () => svc.channelRisk());
  app.get(`${P}/lender/audit`, { preHandler: auth("lender") }, async () => ({ audit: audit.list(), ...audit.head(), anchored: svc.auditAnchor }));
  app.post(`${P}/webhooks`, { preHandler: auth("lender") }, async (req, reply) => {
    const b = parse(schemas.webhook, req.body);
    reply.status(201);
    return webhooks.add(b.url, b.events);
  });
  app.get(`${P}/webhooks`, { preHandler: auth("lender") }, async () => ({ webhooks: webhooks.list(), deliveries: webhooks.deliveries() }));
  app.delete(`${P}/webhooks/:wid`, { preHandler: auth("lender") }, async (req) => webhooks.remove(String((req.params as { wid: string }).wid)));
  app.get(`${P}/agreements/:id/passes`, { preHandler: auth("buyer") }, async (req) => svc.passes(parse(schemas.idParam, req.params).id));
  app.get(`${P}/agreements/:id/return/release`, { preHandler: auth("buyer") }, async (req) => svc.returnReleaseTx(parse(schemas.idParam, req.params).id));
  app.post(`${P}/agreements/:id/return/release`, { preHandler: auth("buyer") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = req.body as { tx?: unknown } | undefined;
    if (!b?.tx) throw new ApiError("invalid_input", "body must be { tx } signed by the buyer");
    return svc.locks.run(id, () => svc.submitReturnRelease(id, b.tx));
  });
  app.post(`${P}/agreements/:id/returns`, { preHandler: auth("buyer") }, async (req, reply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.ret, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.requestReturn(id, b.reason, b.refund_units));
  });
  // A refused payment attempt: the buyer's own statement, kept as evidence. It does not count as payment.
  const attempt = async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = parse(schemas.idParam, req.params);
    const b = parse(schemas.tender, req.body);
    reply.status(201);
    return svc.locks.run(id, () => svc.recordTender(id, b.amount, b.method, b.note));
  };
  app.post(`${P}/agreements/:id/attempts`, { preHandler: auth("buyer") }, attempt);
  app.post(`${P}/agreements/:id/tender`, { preHandler: auth("buyer") }, attempt); // older name, same behaviour
  // Simulated solar device (OpenPAYGO codes).
  app.get(`${P}/agreements/:id/solar`, { preHandler: auth("buyer") }, async (req) => svc.solarCodes(parse(schemas.idParam, req.params).id));
  app.post(`${P}/agreements/:id/solar/code`, { preHandler: auth("buyer") }, async (req) => {
    const { id } = parse(schemas.idParam, req.params);
    const { code } = parse(schemas.solarCode, req.body);
    return svc.locks.run(id, () => svc.solarEnter(id, code));
  });
  app.get(`${P}/agreements/:id/onchain`, { preHandler: auth("public") }, async (req) => svc.onchain(parse(schemas.idParam, req.params).id));
  app.post(`${P}/agreements/:id/anchor`, { preHandler: auth("lender") }, async (req, reply) => {
    reply.status(201);
    return svc.anchor(parse(schemas.idParam, req.params).id);
  });
  app.post(`${P}/verify/chain`, { preHandler: auth("public") }, async (req) => {
    const b = parse(schemas.verifyChain, req.body);
    return svc.verifyOnchain({ agreementTx: b.agreement_tx, link: b.link, j: b.j, anchors: b.anchors, protectedTx: b.protected_tx, protectedSalt: b.protected_salt });
  });
  app.post(`${P}/verify`, { preHandler: auth("public") }, async (req) => {
    const b = parse(schemas.verify, req.body);
    const a = svc.publicViewById(b.agreement_id);
    const valid = await verifyLink(b.link, b.j, a.x0, { n: a.n, version: a.chainVersion });
    // A receipt proves a payment of j units happened; ownership progress is the reconciled ledger (refunds deducted).
    return { agreement_id: a.id, j: b.j, valid, units_proven: valid ? b.j : 0, chain_version: a.chainVersion, x0: a.x0, network: "testnet",
      note: "a receipt proves payment; ownership progress (after refunds) is units_credited in GET /agreements/{id}/status" };
  });

  return app;
}
