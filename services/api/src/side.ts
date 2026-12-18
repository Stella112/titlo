import { createHash, randomBytes, randomUUID } from "node:crypto";
import { canonicalJson, signMeterSession, signSideReceipt, type ccc, type SideReceipt, type SignedMeterSession, type SignedSideReceipt } from "@titlo/ckb";
import { bytesToHex, holdInvoiceParams, MAX_METER_UNITS, MIN_FINAL_EXPIRY_DELTA_MS, sha256, type Hex32, type Script } from "@titlo/core";
import { FiberRpcError, type FiberClient } from "@titlo/fiber";
import type { ContractAuditor } from "./ai.js";
import { KeyedLock } from "./demo.js";
import { ApiError } from "./errors.js";
import type { AgreementRec, Store } from "./store.js";
import type { Webhooks } from "./webhooks.js";

/**
 * Conditional payments that are NOT instalments: a paid contract audit (C40), usage batches (C34) and care steps (C35).
 * Each is a hold invoice with its own random payment hash. None of them touches the ownership ledger or the receipt
 * chain. Money is taken only after the thing paid for exists; otherwise the hold is cancelled.
 */
export type Purpose = "audit" | "meter" | "care";
export type SideState = "Open" | "Received" | "Paid" | "Cancelled" | "Expired";
export interface SidePay {
  paymentHash: Hex32; preimageEnc: string; purpose: Purpose; ref: string; agreementId?: string; invoice: string; amount: string; currency: "CKB" | "tNGN";
  state: SideState; createdAt: string; expiresAt: string; closedAt?: string; reason?: string; receipt?: SignedSideReceipt;
  /** Audit only: what was asked (hash of the document) and, once ready, the encrypted report. */
  contentHash?: Hex32; replyEnc?: string;
}
export interface MeterRec { sessionId: Hex32; agreementId: string; meterId: string; unit: string; units: number; root: Hex32; seq: number; paymentHash: Hex32; used: number; lastLink: Hex32; session?: SignedMeterSession }
export interface CareStep { n: number; label: string; amount: string; paymentHashes: Hex32[] }
export interface CareOrder { id: string; agreementId: string; title: string; at: string; stepHours: number; steps: CareStep[] }
export interface SideData { pays: Record<string, SidePay>; meters: Record<string, MeterRec>; care: Record<string, CareOrder> }

const now = () => new Date().toISOString();
const sha = (s: string | Buffer) => ("0x" + createHash("sha256").update(s).digest("hex")) as Hex32;
export const AUDIT_EXPIRY_S = 900;
/** An audit may start only if this much time is left before the invoice expires. */
const AUDIT_NEEDS_MS = 240_000;
const METER_EXPIRY_S = 900, METER_VALID_MS = 30 * 86_400_000;
/** Rolling short holds (C35): at most this many care steps held or open at once. */
export const CARE_MAX_HELD = 2;
/** Decide this long before a hold's deadline at the latest. */
const CUTOFF_MS = 60_000;
export const PRICES = { auditCkb: 100_000_000n, auditTngn: 5_000n };

export class SidePayments {
  readonly locks = new KeyedLock();
  private quotes = { day: "", total: 0, by: new Map<string, number>() };
  private running = new Set<string>();
  webhooks?: Webhooks;
  constructor(private readonly store: Store, private readonly fiber: FiberClient, private readonly signer: ccc.Signer & { publicKey: string }, private readonly udt: () => Script | undefined, private readonly auditor?: Pick<ContractAuditor, "audit">) {}
  private get d() { return this.store.side; }

  // ---------- engine ----------
  private async open(p: { purpose: Purpose; ref: string; agreementId?: string; amount: bigint; currency: "CKB" | "tNGN"; description: string; expirySec: number; contentHash?: Hex32 }): Promise<SidePay> {
    const udt = p.currency === "tNGN" ? this.udt() : undefined;
    if (p.currency === "tNGN" && !udt) throw new ApiError("invalid_input", "tNGN is not configured on this server");
    const pre = bytesToHex(randomBytes(32)) as Hex32, hash = await sha256(pre);
    // C20: the decision comes long before the payment itself expires, outside Fiber's 160-minute force-close margin.
    const r = await this.fiber.newInvoice(holdInvoiceParams({ paymentHash: hash, amount: p.amount, description: `${p.description} (testnet)`, expirySec: p.expirySec, finalExpiryDeltaMs: Math.max(12 * 3_600_000, p.expirySec * 1000 + MIN_FINAL_EXPIRY_DELTA_MS + 6 * 3_600_000), udtTypeScript: udt }));
    const rec: SidePay = { paymentHash: hash, preimageEnc: this.store.encryptSeed(pre), purpose: p.purpose, ref: p.ref, agreementId: p.agreementId, invoice: r.invoice_address, amount: p.amount.toString(), currency: p.currency, state: "Open",
      createdAt: now(), expiresAt: new Date(Date.now() + p.expirySec * 1000).toISOString(), contentHash: p.contentHash };
    this.d.pays[hash] = rec;
    await this.store.save();
    return rec;
  }
  async refresh(p: SidePay): Promise<SidePay> {
    if (p.state !== "Open" && p.state !== "Received") return p;
    const { status } = await this.fiber.getInvoice(p.paymentHash);
    if (status !== p.state) { p.state = status; if (status !== "Received" && status !== "Open") { p.closedAt ??= now(); p.reason ??= status.toLowerCase(); } if (status === "Paid") p.receipt = await this.receiptFor(p); await this.store.save(); }
    return p;
  }
  /** Take the held money. Returns only once the node reports the invoice Paid. */
  private async settle(p: SidePay) {
    if (p.state !== "Received") throw new ApiError("not_found", "there is no held payment to settle");
    if (Date.parse(p.expiresAt) - CUTOFF_MS / 4 < Date.now()) { await this.cancel(p, "expired"); throw new ApiError("hold_expired", "the time to decide has passed; the held money was released"); }
    await this.fiber.settleInvoice(p.paymentHash, this.store.decryptSeed(p.preimageEnc) as Hex32);
    for (let i = 0; i < 60 && (await this.refresh(p)).state === "Received"; i++) await new Promise((r) => setTimeout(r, 500));
    if ((p.state as SideState) !== "Paid") throw new ApiError("fiber_error", `the payment did not settle (${p.state})`);
  }
  private receiptFor(p: SidePay) {
    const body: SideReceipt = { v: "titlo-side-receipt-v1", purpose: p.purpose, ref: p.ref, payment_hash: p.paymentHash, amount: p.amount, currency: p.currency, content_hash: p.contentHash ?? null, settled_at: p.closedAt ?? now(), network: "testnet" };
    return signSideReceipt(this.signer, body);
  }
  private async cancel(p: SidePay, reason: string) {
    if (p.state !== "Open" && p.state !== "Received") return;
    p.reason = reason;
    try { p.state = (await this.fiber.cancelInvoice(p.paymentHash)).status; p.closedAt = now(); }
    catch (e) { if (!(e instanceof FiberRpcError)) throw e; await this.refresh(p); }
    await this.store.save();
  }
  private emit(type: "audit.settled" | "audit.cancelled", p: SidePay) {
    this.webhooks?.emit(type, { payment_hash: p.paymentHash, amount: p.amount, currency: p.currency, document_hash: p.contentHash, ...(type === "audit.cancelled" ? { reason: p.reason } : {}) });
  }

  // ---------- paid audit (C40) ----------
  private takeQuote(address: string) {
    const day = now().slice(0, 10), q = this.quotes;
    if (q.day !== day) { q.day = day; q.total = 0; q.by.clear(); }
    const n = q.by.get(address) ?? 0;
    if (q.total >= 300 || n >= 30) throw new ApiError("limit_exceeded", "too many audit quotes today; try again after 00:00 UTC");
    q.total++; q.by.set(address, n + 1);
  }
  private bill(p: SidePay) {
    return { invoice: p.invoice, payment_hash: p.paymentHash, amount: p.amount, currency: p.currency, expires_at: p.expiresAt, agreement_ref: p.ref, document_hash: p.contentHash, network: "testnet" as const };
  }
  private returned(p: SidePay) {
    return new ApiError("audit_failed", `No audit was delivered and you were not charged: ${p.reason ?? p.state.toLowerCase()}.`, { payment_hash: p.paymentHash, payment: p.state.toLowerCase(), recovery: "The held money is released to your node. It is back when your own node shows this payment as Failed." });
  }
  /** One call for the whole exchange: without a paid hash it throws payment_required with the invoice; with one it returns the report. */
  async paidAudit(i: { document: Buffer; currency: "CKB" | "tNGN"; paymentHash?: Hex32; address: string }) {
    if (!this.auditor) throw new ApiError("not_found", "the contract audit is switched off");
    const contentHash = sha(i.document);
    if (!i.paymentHash) {
      this.takeQuote(i.address);
      const p = await this.open({ purpose: "audit", ref: `audit-${contentHash.slice(2, 18)}`, amount: i.currency === "CKB" ? PRICES.auditCkb : PRICES.auditTngn, currency: i.currency, description: `Titlo contract audit ${contentHash.slice(0, 18)}`, expirySec: AUDIT_EXPIRY_S, contentHash });
      throw new ApiError("payment_required", "Pay this invoice, then send the same request with the header X-Titlo-Payment-Hash. The money is held and taken only when the report is ready.", this.bill(p));
    }
    const p = this.d.pays[i.paymentHash];
    if (!p || p.purpose !== "audit") throw new ApiError("not_found", "no audit invoice with that payment hash");
    if (p.contentHash !== contentHash) throw new ApiError("invalid_input", "this payment was made for a different document");
    return this.locks.run(p.paymentHash, () => this.deliver(p, i.document));
  }
  private async deliver(p: SidePay, document: Buffer) {
    await this.refresh(p);
    const report = () => ({ ...(JSON.parse(this.store.decryptText(p.replyEnc!)) as Record<string, unknown>), payment: { state: "settled", payment_hash: p.paymentHash, amount: p.amount, currency: p.currency }, receipt: p.receipt });
    if (p.state === "Paid" && p.replyEnc) return report();
    if (p.state === "Open") throw new ApiError("payment_required", "this invoice has not been paid yet", this.bill(p));
    if (p.state !== "Received") throw this.returned(p);
    if (!p.replyEnc) {
      this.running.add(p.paymentHash);
      try {
        if (Date.parse(p.expiresAt) - Date.now() < AUDIT_NEEDS_MS) throw new Error("too little time was left to finish the audit");
        const text = readDocument(document);
        const r = await Promise.race([this.auditor!.audit(text, `paid:${p.paymentHash}`), new Promise<never>((_, no) => setTimeout(() => no(new Error("the audit took too long")), AUDIT_NEEDS_MS - 30_000).unref())]);
        const f = r.figures;
        if (!f.cash_price && !f.stated_total && !f.instalment_amount && !f.instalment_count) throw new Error("no contract terms were found in this document");
        p.replyEnc = this.store.encryptText(JSON.stringify({ ...r, report_hash: sha(canonicalJson(r)) }));
        await this.store.save();
      } catch (e) {
        await this.cancel(p, (e as Error).message);
        this.emit("audit.cancelled", p);
        throw this.returned(p);
      } finally { this.running.delete(p.paymentHash); }
    }
    // The report exists and is saved: only now is the money taken.
    await this.settle(p);
    this.emit("audit.settled", p);
    return report();
  }

  // ---------- usage batches (C34) ----------
  meterId = (a: AgreementRec) => `meter-${a.id.slice(2, 12)}`;
  meterUnit = (a: AgreementRec) => (a.assetType === "solar" ? "kWh" : "km");
  meterPrice = (a: AgreementRec) => { const x = BigInt(a.unitPrice) / 10n; return x > 0n ? x : 1n; };
  private meterView(a: AgreementRec, m: MeterRec) {
    const p = this.d.pays[m.paymentHash]!;
    return { session_id: m.sessionId, meter_id: m.meterId, unit: m.unit, units: m.units, root: m.root, used: m.used, payment_hash: p.paymentHash, amount: p.amount, currency: p.currency, payment: p.state, invoice: p.state === "Open" ? p.invoice : undefined, expires_at: p.expiresAt, session: p.state === "Paid" ? m.session ?? null : null, receipt: p.receipt ?? null, counts_toward_ownership: false };
  }
  meters(a: AgreementRec) {
    return { meter_id: this.meterId(a), unit: this.meterUnit(a), unit_price: this.meterPrice(a).toString(), currency: a.currency ?? "CKB", max_units: MAX_METER_UNITS, simulated_meter: true,
      batches: Object.values(this.d.meters).filter((m) => m.agreementId === a.id).sort((x, y) => x.seq - y.seq).map((m) => this.meterView(a, m)) };
  }
  async buyUnits(a: AgreementRec, b: { session_id: Hex32; root: Hex32; units: number }) {
    active(a);
    if (this.d.meters[b.session_id]) throw new ApiError("invalid_input", "this batch id was already used; make a new one");
    if (Object.values(this.d.meters).some((m) => m.root === b.root)) throw new ApiError("invalid_input", "this spending chain was already used; make a new one");
    const mine = Object.values(this.d.meters).filter((m) => m.agreementId === a.id);
    for (const m of mine) { const p = this.d.pays[m.paymentHash]!; if (p.state === "Open") await this.cancel(p, "superseded"); }
    if (mine.some((m) => this.d.pays[m.paymentHash]!.state === "Received")) throw new ApiError("hold_pending", "a batch is still being issued; try again in a few seconds");
    const unit = this.meterUnit(a);
    const p = await this.open({ purpose: "meter", ref: b.session_id, agreementId: a.id, amount: BigInt(b.units) * this.meterPrice(a), currency: a.currency ?? "CKB", description: `Titlo usage ${a.id.slice(0, 10)} ${b.units} ${unit} root ${b.root.slice(0, 18)}`, expirySec: METER_EXPIRY_S, contentHash: b.root });
    const m: MeterRec = { sessionId: b.session_id, agreementId: a.id, meterId: this.meterId(a), unit, units: b.units, root: b.root, seq: Math.max(0, ...mine.map((x) => x.seq)) + 1, paymentHash: p.paymentHash, used: 0, lastLink: b.root };
    this.d.meters[b.session_id] = m;
    await this.store.save();
    return this.meterView(a, m);
  }
  private async issueUnits(m: MeterRec) {
    const p = this.d.pays[m.paymentHash]!;
    await this.refresh(p);
    if (p.state !== "Received") return;
    const t = Date.now();
    // Sign and save first, take the money second: the batch is shown only once the payment is Paid, and a crash between the two loses nothing.
    m.session ??= await signMeterSession(this.signer, { v: "titlo-meter-v1", session_id: m.sessionId, agreement_id: m.agreementId, meter_id: m.meterId, unit: m.unit, units: m.units, root: m.root, seq: m.seq, payment_hash: m.paymentHash, issued_at: t, valid_until: t + METER_VALID_MS });
    await this.store.save();
    await this.settle(p);
  }
  private meter(a: AgreementRec, sid: string) {
    const m = this.d.meters[sid];
    if (!m || m.agreementId !== a.id) throw new ApiError("not_found", "usage batch not found");
    return m;
  }
  async batch(a: AgreementRec, sid: string) {
    const m = this.meter(a, sid);
    await this.locks.run(m.paymentHash, () => this.issueUnits(m));
    return this.meterView(a, m);
  }
  /** The meter reports usage with the link the customer released. Usage accounting only: no money moves here (C38). */
  async reportUsage(a: AgreementRec, sid: string, k: number, link: Hex32) {
    const m = this.meter(a, sid);
    return this.locks.run(m.paymentHash, async () => {
      const { verifyMeterLink } = await import("@titlo/core");
      if (!m.session || this.d.pays[m.paymentHash]!.state !== "Paid") throw new ApiError("invalid_input", "this batch is not paid yet");
      if (k > m.units) throw new ApiError("invalid_input", "more units than were paid for");
      if (k === m.used && link === m.lastLink) return this.meterView(a, m);
      if (k <= m.used) throw new ApiError("invalid_input", "those units were already reported");
      if (!(await verifyMeterLink(m.sessionId, link, k, m.lastLink, m.used))) throw new ApiError("hash_mismatch_input", "the customer did not release those units");
      m.used = k; m.lastLink = link;
      await this.store.save();
      return this.meterView(a, m);
    });
  }

  // ---------- care steps (C35) ----------
  private careView(o: CareOrder, full: boolean) {
    return { id: o.id, title: o.title, at: o.at, step_hours: o.stepHours, steps: o.steps.map((s) => {
      const p = s.paymentHashes.length ? this.d.pays[s.paymentHashes.at(-1)!] : undefined;
      return { n: s.n, label: s.label, amount: s.amount, state: p?.state ?? "Unpaid", payment_hash: p?.paymentHash ?? null, decide_by: p?.state === "Received" ? p.expiresAt : null, reason: p?.reason ?? null, receipt: full ? p?.receipt ?? null : null, invoice: full && p?.state === "Open" ? p.invoice : undefined };
    }) };
  }
  care(a: AgreementRec) { return { currency: a.currency ?? "CKB", max_held_at_once: CARE_MAX_HELD, counts_toward_ownership: false, orders: Object.values(this.d.care).filter((o) => o.agreementId === a.id).map((o) => this.careView(o, true)) }; }
  async createCare(a: AgreementRec, b: { title: string; step_hours: number; steps: { label: string; amount: bigint }[] }) {
    active(a);
    if (Object.values(this.d.care).filter((o) => o.agreementId === a.id).length >= 10) throw new ApiError("limit_exceeded", "this agreement already has 10 care plans");
    const cap = BigInt(a.unitPrice) * 5n;
    if (b.steps.some((s) => s.amount < 1n || s.amount > cap)) throw new ApiError("limit_exceeded", "each step may cost at most five days' payment");
    const o: CareOrder = { id: randomUUID(), agreementId: a.id, title: b.title, at: now(), stepHours: b.step_hours, steps: b.steps.map((s, i) => ({ n: i + 1, label: s.label, amount: s.amount.toString(), paymentHashes: [] })) };
    this.d.care[o.id] = o;
    await this.store.save();
    return this.careView(o, true);
  }
  private step(a: AgreementRec, oid: string, n: number) {
    const o = this.d.care[oid], s = o?.steps[n - 1];
    if (!o || o.agreementId !== a.id || !s) throw new ApiError("not_found", "care step not found");
    return { o, s, p: s.paymentHashes.length ? this.d.pays[s.paymentHashes.at(-1)!] : undefined };
  }
  async careInvoice(a: AgreementRec, oid: string, n: number) {
    active(a);
    return this.locks.run(`care:${a.id}`, async () => {
      const { o, s, p } = this.step(a, oid, n);
      if (p) await this.refresh(p);
      if (p?.state === "Received" || p?.state === "Paid") throw new ApiError("invoice_exists", "this step is already paid or held");
      if (o.steps.slice(0, n - 1).some((x) => { const q = x.paymentHashes.at(-1); return !q || !["Received", "Paid"].includes(this.d.pays[q]!.state); })) throw new ApiError("invalid_input", "pay the earlier steps first");
      const live = Object.values(this.d.care).filter((x) => x.agreementId === a.id).flatMap((x) => x.steps.flatMap((y) => y.paymentHashes)).map((h) => this.d.pays[h]!).filter((x) => x.state === "Received");
      if (live.length >= CARE_MAX_HELD) throw new ApiError("hold_pending", `only ${CARE_MAX_HELD} steps are held at a time; the lender must decide one first`);
      if (p?.state === "Open") await this.cancel(p, "superseded");
      const q = await this.open({ purpose: "care", ref: `${oid}:${n}`, agreementId: a.id, amount: BigInt(s.amount), currency: a.currency ?? "CKB", description: `Titlo care ${a.id.slice(0, 10)} ${oid.slice(0, 8)} step ${n}`, expirySec: o.stepHours * 3600 });
      s.paymentHashes.push(q.paymentHash);
      await this.store.save();
      return { invoice: q.invoice, payment_hash: q.paymentHash, amount: q.amount, currency: q.currency, expires_at: q.expiresAt, mentions: [`Titlo care ${a.id.slice(0, 10)} ${oid.slice(0, 8)} step ${n}`], network: "testnet" };
    });
  }
  careAmount(a: AgreementRec, oid: string, n: number) { return BigInt(this.step(a, oid, n).s.amount); }
  async decideCare(a: AgreementRec, oid: string, n: number, take: boolean, reason?: string) {
    const { o, p } = this.step(a, oid, n);
    if (!p) throw new ApiError("not_found", "this step is not paid yet");
    return this.locks.run(p.paymentHash, async () => {
      await this.refresh(p);
      if (p.state !== "Received") throw new ApiError("not_found", "there is no held payment on this step");
      if (take) await this.settle(p); else await this.cancel(p, reason ?? "the lender gave it back");
      return { step: this.careView(o, true).steps[n - 1], refund: take ? null : "The held money is released. It is back when the buyer's own node shows the payment as Failed." };
    });
  }

  /** Tracker: follow open payments, hand out paid batches, and release anything not decided in time. */
  async tick() {
    for (const p of Object.values(this.d.pays)) {
      if (p.state !== "Open" && p.state !== "Received") continue;
      if (this.running.has(p.paymentHash)) continue;
      try {
        await this.locks.run(p.paymentHash, async () => {
          await this.refresh(p);
          if (p.state !== "Received") return;
          const m = p.purpose === "meter" ? this.d.meters[p.ref] : undefined;
          if (Date.parse(p.expiresAt) - CUTOFF_MS < Date.now()) { await this.cancel(p, "not decided in time"); if (p.purpose === "audit") this.emit("audit.cancelled", p); }
          else if (m) await this.issueUnits(m);
        });
      } catch (e) { console.error(`side ${p.purpose} ${p.paymentHash.slice(0, 10)}: ${(e as Error).message}`); }
    }
  }
}

function active(a: AgreementRec) {
  if (!a.acceptance && !a.buyerPubkey) throw new ApiError("invalid_input", "the buyer has not accepted this agreement yet");
  if (a.returnedAt) throw new ApiError("invalid_input", "the product was returned; this agreement has ended");
}
/** Text only. A file that is not readable text fails, and the payer gets the money back. */
export function readDocument(b: Buffer): string {
  let t: string;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { throw new Error("the file is damaged or is not a text file"); }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(t)) throw new Error("the file is damaged or is not a text file");
  if (t.trim().length < 80) throw new Error("the document is too short to be a contract");
  if (t.length > 20_000) throw new Error("the document is longer than 20,000 characters");
  return t;
}
