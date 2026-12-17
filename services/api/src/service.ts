import { randomBytes, randomUUID } from "node:crypto";
import {
  applyPaid, chainInvoiceParams, chainRoot, holdInvoiceParams, linkAt, markIssued, minUnits, newChainState,
  planHold, planInvoice, priceFor, sha256Bytes, toHex32, bytesToHex, type Hex32, type InvoicePlan,
} from "@titlo/core";
import { FiberClient, FiberRpcError, type Hex } from "@titlo/fiber";
import { ApiError } from "./errors.js";
import type { AgreementRec, AssetType, InvoiceRec, Store } from "./store.js";

const now = () => new Date().toISOString();
const hexUtf8 = (s: string) => ("0x" + Buffer.from(s, "utf8").toString("hex")) as Hex;

/** Normal invoices: pay within 10 min. Holds: 24 h final TLC delta (Correction 1/6). */
const NORMAL_INVOICE_EXPIRY_S = 600;
const HOLD_FINAL_EXPIRY_DELTA_MS = 24 * 3600 * 1000;
const MAX_FEE = 10_000_000n; // 0.1 CKB routing fee cap

export interface CreateAgreementInput {
  assetType: AssetType;
  assetDescription: string;
  n: number;
  unitPrice: bigint;
  cashPrice: bigint;
  hpPrice: bigint;
  deposit: bigint;
  buyerPubkey: string;
}

export class TitloService {
  private lenderPubkey = "";
  constructor(private readonly store: Store, private readonly fiber: FiberClient) {}

  async init() {
    const info = await this.fiber.nodeInfo();
    this.lenderPubkey = info.pubkey;
  }

  private must(id: string): AgreementRec {
    const a = this.store.get(id);
    if (!a) throw new ApiError("not_found", "agreement not found", { id });
    return a;
  }
  private seed(a: AgreementRec) { return this.store.decryptSeed(a.seedEnc); }

  async createAgreement(i: CreateAgreementInput): Promise<AgreementRec> {
    if (i.hpPrice < i.cashPrice) throw new ApiError("invalid_input", "hire-purchase price must be >= cash price");
    if (i.deposit + BigInt(i.n) * i.unitPrice !== i.hpPrice)
      throw new ApiError("invalid_input", "deposit + n × unitPrice must equal hpPrice", {
        expected: (i.deposit + BigInt(i.n) * i.unitPrice).toString(),
      });
    const seed = bytesToHex(randomBytes(32));
    const id = bytesToHex(randomBytes(32));
    const a: AgreementRec = {
      id, createdAt: now(), assetType: i.assetType, assetDescription: i.assetDescription, n: i.n,
      unitPrice: i.unitPrice.toString(), cashPrice: i.cashPrice.toString(), hpPrice: i.hpPrice.toString(),
      deposit: i.deposit.toString(),
      // CLAUDE.md §3: Protected after half; three-fifths for vehicles.
      threshold: i.assetType === "car" ? { num: 3, den: 5 } : { num: 1, den: 2 },
      buyerPubkey: i.buyerPubkey, lenderPubkey: this.lenderPubkey,
      x0: await chainRoot(seed, id, i.n), seedEnc: this.store.encryptSeed(seed),
      chain: newChainState(i.n), invoices: [], receipts: [], refunds: [], returns: [], tenders: [],
    };
    this.store.put(a);
    await this.store.save();
    return a;
  }

  publicView(a: AgreementRec) {
    const { seedEnc: _secret, chain, ...rest } = a;
    return { ...rest, chain: { n: chain.n, last: chain.last } };
  }

  publicViewById(id: string) { return this.publicView(this.must(id)); }

  status(id: string) {
    const a = this.must(id);
    const paid = a.receipts.reduce((s, r) => s + BigInt(r.amount), 0n);
    const refunded = a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").reduce((s, r) => s + BigInt(r.amount), 0n);
    const total = BigInt(a.deposit) + paid - refunded;
    const hp = BigInt(a.hpPrice);
    const isProtected = total * BigInt(a.threshold.den) >= hp * BigInt(a.threshold.num);
    let next: number | null = null;
    try { next = minUnits(a.chain); } catch { next = null; }
    return {
      agreement_id: a.id,
      network: "testnet",
      units_paid: a.chain.last,
      units_total: a.n,
      instalments_paid: paid.toString(),
      refunded: refunded.toString(),
      deposit: a.deposit,
      total_paid: total.toString(),
      hp_price: a.hpPrice,
      remaining: (hp - total > 0n ? hp - total : 0n).toString(),
      threshold: `${a.threshold.num}/${a.threshold.den}`,
      protected: isProtected,
      min_units_next_invoice: next,
      holds_pending: a.invoices.filter((x) => x.kind === "hold" && x.state === "Received").map((x) => ({ day: x.preimageIndex, payment_hash: x.paymentHash, deadline: x.holdDeadline })),
      completed: a.chain.last === a.n,
    };
  }

  /** Cancel a still-Open invoice so only one payable invoice exists per agreement. */
  private async retireOpen(a: AgreementRec) {
    for (const inv of a.invoices.filter((x) => x.state === "Open")) {
      try {
        await this.fiber.cancelInvoice(inv.paymentHash);
        this.close(inv, "Cancelled", "superseded");
      } catch (e) {
        if (!(e instanceof FiberRpcError)) throw e;
        await this.refreshInvoice(a, inv); // likely paid or received meanwhile
        if (inv.state === "Open") throw e;
      }
    }
  }

  async requestInvoice(id: string, units: number, kind: "normal" | "hold", holdSeconds = 86_400) {
    const a = this.must(id);
    if (a.invoices.some((x) => x.kind === "hold" && x.state === "Received"))
      throw new ApiError("hold_pending", "a held payment awaits the lender's settle/cancel decision");
    await this.retireOpen(a);
    if (a.invoices.some((x) => x.kind === "hold" && x.state === "Received"))
      throw new ApiError("hold_pending", "a held payment awaits the lender's settle/cancel decision");
    const plan: InvoicePlan = kind === "hold" ? planHold(a.chain) : planInvoice(a.chain, units);
    const seed = this.seed(a);
    const hash = await linkAt(seed, a.id, a.n, plan.hashIndex);
    const amount = priceFor(plan.units, BigInt(a.unitPrice));
    const description = `Titlo ${a.assetType} ${a.id.slice(0, 10)} units ${plan.hashIndex + 1}-${plan.preimageIndex} (testnet)`;
    const params = kind === "hold"
      ? holdInvoiceParams({ paymentHash: hash, amount, description, expirySec: holdSeconds, finalExpiryDeltaMs: HOLD_FINAL_EXPIRY_DELTA_MS })
      : await chainInvoiceParams({ preimage: await linkAt(seed, a.id, a.n, plan.preimageIndex), expectedPaymentHash: hash, amount, description, expirySec: NORMAL_INVOICE_EXPIRY_S });
    // Burn the hash before calling the node: if the RPC succeeds but we crash, we must never reuse it.
    a.chain = markIssued(a.chain, plan);
    await this.store.save();
    const r = await this.fiber.newInvoice(params);
    if (r.invoice.data.payment_hash.toLowerCase() !== hash) throw new ApiError("hash_mismatch", "node returned a different payment hash");
    const t = Date.now();
    const rec: InvoiceRec = {
      paymentHash: hash, invoiceAddress: r.invoice_address, kind, units: plan.units, hashIndex: plan.hashIndex,
      preimageIndex: plan.preimageIndex, amount: amount.toString(), state: "Open", createdAt: new Date(t).toISOString(),
      expiresAt: new Date(t + (kind === "hold" ? holdSeconds : NORMAL_INVOICE_EXPIRY_S) * 1000).toISOString(),
      ...(kind === "hold" ? { holdDeadline: new Date(t + holdSeconds * 1000).toISOString() } : {}),
    };
    a.invoices.push(rec);
    await this.store.save();
    return { invoice: r.invoice_address, payment_hash: hash, amount: rec.amount, units: plan.units, kind, link_index: plan.preimageIndex, expires_at: rec.expiresAt, hold_deadline: rec.holdDeadline, network: "testnet" };
  }

  private findHold(a: AgreementRec, day: number) {
    const h = a.invoices.find((x) => x.kind === "hold" && x.preimageIndex === day && x.state === "Received");
    if (!h) throw new ApiError("not_found", `no received hold for day ${day}`, { day });
    return h;
  }

  async settleHold(id: string, day: number) {
    const a = this.must(id);
    const h = this.findHold(a, day);
    if (h.holdDeadline && Date.parse(h.holdDeadline) < Date.now()) throw new ApiError("hold_expired", "hold deadline passed; it is being refunded");
    await this.fiber.settleInvoice(h.paymentHash, await linkAt(this.seed(a), a.id, a.n, h.preimageIndex));
    await this.waitInvoice(a, h, ["Paid"]);
    return { day, payment_hash: h.paymentHash, state: h.state, units_paid: a.chain.last };
  }

  async cancelHold(id: string, day: number, reason = "lender_cancel") {
    const a = this.must(id);
    const h = this.findHold(a, day);
    await this.cancelReceivedHold(a, h, reason);
    return { day, payment_hash: h.paymentHash, state: h.state, refund: "automatic (held payment released back to buyer)" };
  }

  private async cancelReceivedHold(a: AgreementRec, h: InvoiceRec, reason: string) {
    const r = await this.fiber.cancelInvoice(h.paymentHash);
    this.close(h, r.status === "Cancelled" ? "Cancelled" : (r.status as InvoiceRec["state"]), reason);
    a.refunds.push({ kind: "hold_cancel", paymentHash: h.paymentHash, amount: h.amount, reason, status: "released", at: now() });
    await this.store.save();
  }

  async requestReturn(id: string, reason: string, refundUnits: number) {
    const a = this.must(id);
    const cancelled: Hex32[] = [];
    for (const h of a.invoices.filter((x) => x.kind === "hold" && x.state === "Received")) {
      await this.cancelReceivedHold(a, h, `return:${reason}`);
      cancelled.push(h.paymentHash);
    }
    const ret = { id: randomUUID(), reason, requestedAt: now(), holdsCancelled: cancelled, refundAmount: "0", status: "processed" } as AgreementRec["returns"][number];
    if (refundUnits > 0) {
      const amount = priceFor(refundUnits, BigInt(a.unitPrice));
      const paid = a.receipts.reduce((s, r) => s + BigInt(r.amount), 0n);
      const already = a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").reduce((s, r) => s + BigInt(r.amount), 0n);
      if (amount > paid - already) throw new ApiError("limit_exceeded", "refund exceeds amount paid", { paid: (paid - already).toString() });
      const records: Record<Hex, Hex> = { "0x1": hexUtf8("titlo"), "0x2": a.id, "0x3": hexUtf8(`return:${reason}`.slice(0, 64)) };
      const s = await this.fiber.sendPayment({ target_pubkey: a.buyerPubkey, amount: `0x${amount.toString(16)}`, keysend: true, custom_records: records, timeout: "0x3c", max_fee_amount: `0x${MAX_FEE.toString(16)}` });
      let p = s;
      for (let i = 0; i < 60 && (p.status === "Created" || p.status === "Inflight"); i++) {
        await new Promise((r) => setTimeout(r, 1000));
        p = await this.fiber.getPayment(s.payment_hash);
      }
      a.refunds.push({ kind: "keysend", paymentHash: s.payment_hash as Hex32, amount: amount.toString(), reason: `return:${reason}`, status: p.status, at: now(), customRecords: records });
      ret.refundPaymentHash = s.payment_hash as Hex32;
      ret.refundAmount = amount.toString();
      ret.status = p.status === "Success" ? "refunded" : `refund_${p.status.toLowerCase()}`;
    }
    a.returns.push(ret);
    await this.store.save();
    return ret;
  }

  async recordTender(id: string, amount: bigint, method: string, note?: string) {
    const a = this.must(id);
    const at = now();
    const body = JSON.stringify({ agreement_id: a.id, amount: amount.toString(), method, note: note ?? null, at });
    const recordHash = bytesToHex(await sha256Bytes(new TextEncoder().encode(body)));
    const t = { id: randomUUID(), amount: amount.toString(), method, ...(note ? { note } : {}), at, recordHash };
    a.tenders.push(t);
    await this.store.save();
    return { ...t, canonical: body };
  }

  receipts(id: string) { return this.must(id).receipts; }

  private close(inv: InvoiceRec, state: InvoiceRec["state"], reason: string) {
    inv.state = state;
    inv.closedAt = now();
    inv.closeReason = reason;
  }

  private async refreshInvoice(a: AgreementRec, inv: InvoiceRec) {
    const { status } = await this.fiber.getInvoice(inv.paymentHash);
    if (status === inv.state) return;
    if (status === "Paid") {
      a.chain = applyPaid(a.chain, { units: inv.units, preimageIndex: inv.preimageIndex, hashIndex: inv.hashIndex });
      const link = await linkAt(this.seed(a), a.id, a.n, inv.preimageIndex);
      a.receipts.push({ j: inv.preimageIndex, link, paymentHash: inv.paymentHash, units: inv.units, amount: inv.amount, paidAt: now() });
      this.close(inv, "Paid", "paid");
    } else if (status === "Received") {
      inv.state = "Received";
    } else {
      this.close(inv, status, status.toLowerCase());
    }
    await this.store.save();
  }

  private async waitInvoice(a: AgreementRec, inv: InvoiceRec, want: InvoiceRec["state"][], timeoutMs = 60_000) {
    const t0 = Date.now();
    while (!want.includes(inv.state)) {
      if (Date.now() - t0 > timeoutMs) throw new ApiError("fiber_error", `invoice did not reach ${want.join("/")}`);
      await new Promise((r) => setTimeout(r, 500));
      await this.refreshInvoice(a, inv);
    }
  }

  /** Tracker tick: apply payments and enforce hold deadlines (Correction 6). */
  async tick() {
    for (const a of this.store.all()) {
      for (const inv of a.invoices.filter((x) => x.state === "Open" || x.state === "Received")) {
        try {
          await this.refreshInvoice(a, inv);
          if (inv.kind === "hold" && inv.state === "Received" && inv.holdDeadline && Date.parse(inv.holdDeadline) < Date.now())
            await this.cancelReceivedHold(a, inv, "hold_expired");
        } catch (e) {
          console.error(`tick ${a.id.slice(0, 10)} ${inv.paymentHash.slice(0, 10)}: ${(e as Error).message}`);
        }
      }
    }
  }
}

export { toHex32 };
