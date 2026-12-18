/**
 * Titlo client for developers and AI agents (testnet): pay for a contract audit over Fiber, per result.
 *   const titlo = new Titlo({ wallet: fiberWallet(client), payees: [TITLO_NODE], maxPerAudit: 100_000_000n, maxPerDay: 500_000_000n });
 *   const report = await titlo.audit(text);
 * The wallet is yours. Every invoice is checked against your own limits and list of payees before anything is paid.
 */
import { createHash } from "node:crypto";
import { verifySideReceipt, type SignedSideReceipt } from "@titlo/ckb";
import { plainInvoiceProblems, type ParsedInvoice, type ScriptJson } from "@titlo/core";
import type { FiberClient, Hex } from "@titlo/fiber";

export interface Wallet {
  parse(invoice: string): Promise<ParsedInvoice>;
  /** Route fee for this payment, without paying. */
  quoteFee(invoice: string, maxFee: bigint): Promise<bigint>;
  pay(invoice: string, maxFee: bigint): Promise<void>;
  status(paymentHash: string): Promise<"Created" | "Inflight" | "Success" | "Failed">;
}
/** Use a Fiber v0.10.1 node as the wallet. */
export function fiberWallet(c: FiberClient): Wallet {
  const fee = (v: bigint) => `0x${v.toString(16)}` as Hex;
  return {
    parse: async (invoice) => (await c.call<{ invoice: ParsedInvoice }>("parse_invoice", [{ invoice }])).invoice,
    quoteFee: async (invoice, max) => BigInt((await c.sendPayment({ invoice, max_fee_amount: fee(max), dry_run: true })).fee),
    pay: async (invoice, max) => { await c.sendPayment({ invoice, max_fee_amount: fee(max) }); },
    status: async (h) => (await c.getPayment(h as Hex)).status,
  };
}
export interface TitloOptions {
  wallet: Wallet; baseUrl?: string;
  /** Fiber node keys you are willing to pay. */
  payees: string[];
  /** Limits in the smallest unit of `currency` (shannons, or 1/100 tNGN). Route fees count toward them. */
  maxPerAudit: bigint; maxPerDay: bigint; maxFee?: bigint;
  currency?: "CKB" | "tNGN"; /** Token script, needed for tNGN. */ udt?: ScriptJson;
  /** Titlo's signing key: when given, the receipt's signature is checked. */
  signer?: string;
  fetch?: typeof fetch; log?: (e: { at: string; event: string; payment_hash?: string; amount?: string; fee?: string; reason?: string }) => void;
}
export class TitloError extends Error { constructor(public code: string, message: string, public details?: unknown) { super(message); this.name = "TitloError"; } }
export interface AuditReport { findings: unknown[]; corrections: unknown[]; computed: unknown; report_hash: string; payment: { state: string; payment_hash: string; amount: string; currency: string }; receipt: SignedSideReceipt; [k: string]: unknown }
interface Bill { invoice: string; payment_hash: string; amount: string; currency: string; expires_at: string; document_hash: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export class Titlo {
  private day = ""; private spent = 0n; private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly o: TitloOptions) { if (!o.payees.length) throw new TitloError("invalid_input", "list the node keys you are willing to pay"); }
  private note(event: string, x: object = {}) { this.o.log?.({ at: new Date().toISOString(), event, ...x }); }

  /** Pays for one audit and returns the report. If no report is delivered, waits for the money to be back and throws audit_failed. */
  audit(file: string | Uint8Array): Promise<AuditReport> {
    const p = this.queue.then(() => this.run(file), () => this.run(file)); // one at a time, so the daily limit cannot be raced
    this.queue = p.catch(() => undefined);
    return p;
  }
  private async run(file: string | Uint8Array): Promise<AuditReport> {
    const currency = this.o.currency ?? "CKB", maxFee = this.o.maxFee ?? this.o.maxPerAudit / 10n;
    const bytes = typeof file === "string" ? Buffer.from(file, "utf8") : Buffer.from(file);
    const body = JSON.stringify({ ...(typeof file === "string" ? { text: file } : { file_base64: bytes.toString("base64") }), currency });
    const first = await this.post(body);
    if (first.status !== 402) throw new TitloError(first.json?.error?.code ?? "unexpected", first.json?.error?.message ?? `HTTP ${first.status}`, first.json);
    const bill = first.json as unknown as Bill, amount = BigInt(bill.amount), doc = "0x" + createHash("sha256").update(bytes).digest("hex");
    // Nothing is paid unless the invoice itself, read by your own node, says what the server says.
    const inv = await this.o.wallet.parse(bill.invoice), payee = String(inv.data.attrs.find((a) => "payee_public_key" in a)?.payee_public_key ?? "");
    const bad = plainInvoiceProblems(inv, { payee: this.o.payees.find((k) => k.toLowerCase() === payee.toLowerCase()) ?? this.o.payees[0]!, amount, udt: currency === "tNGN" ? this.o.udt ?? null : null, paymentHash: bill.payment_hash, mentions: ["Titlo contract audit", doc.slice(0, 18)] });
    if (bill.currency !== currency) bad.push("it is in another currency");
    if (bad.length) { this.note("refused", { payment_hash: bill.payment_hash, reason: bad.join("; ") }); throw new TitloError("invoice_refused", `not paid: ${bad.join("; ")}`); }
    const day = new Date().toISOString().slice(0, 10); if (day !== this.day) { this.day = day; this.spent = 0n; }
    const worst = amount + maxFee;
    if (worst > this.o.maxPerAudit + maxFee || this.spent + worst > this.o.maxPerDay) { this.note("refused", { payment_hash: bill.payment_hash, reason: "over your limit" }); throw new TitloError("limit_exceeded", `not paid: ${amount} is over your limit`, { spent_today: this.spent.toString() }); }
    const fee = await this.o.wallet.quoteFee(bill.invoice, maxFee);
    this.spent += worst; // reserved until the outcome is known
    this.note("paying", { payment_hash: bill.payment_hash, amount: bill.amount, fee: fee.toString() });
    try { await this.o.wallet.pay(bill.invoice, maxFee); } catch (e) { this.spent -= worst; throw new TitloError("payment_failed", (e as Error).message); }
    let last: Awaited<ReturnType<Titlo["post"]>> | undefined;
    for (const until = Date.parse(bill.expires_at); Date.now() < until;) {
      last = await this.post(body, bill.payment_hash).catch(() => undefined); // a dropped connection is safe to repeat: one payment buys one audit
      if (last && last.status !== 402 && last.status < 500) break;
      if (last?.status === 402 && (await this.o.wallet.status(bill.payment_hash)) === "Failed") break;
      await sleep(1000);
    }
    if (last?.status === 200) {
      const r = last.json as unknown as AuditReport;
      if (this.o.signer && (!(await verifySideReceipt(r.receipt, this.o.signer)) || r.receipt.payment_hash !== bill.payment_hash || r.receipt.content_hash !== doc)) throw new TitloError("bad_receipt", "the report came with a receipt that does not match", r);
      this.note("settled", { payment_hash: bill.payment_hash, amount: bill.amount });
      return r;
    }
    // Not delivered: the money is back only when your own node says so.
    let back = false;
    for (let i = 0; i < 60 && !back; i++) { back = (await this.o.wallet.status(bill.payment_hash)) === "Failed"; if (!back) await sleep(1000); }
    if (back) this.spent -= worst;
    this.note(back ? "returned" : "recovery_pending", { payment_hash: bill.payment_hash, reason: last?.json?.error?.message });
    throw new TitloError(last?.json?.error?.code ?? "no_answer", last?.json?.error?.message ?? "no report was delivered", { payment_hash: bill.payment_hash, money_back: back });
  }
  private async post(body: string, hash?: string) {
    const r = await (this.o.fetch ?? fetch)(`${this.o.baseUrl ?? "https://titlo.16-61-50-207.sslip.io/api/v1"}/audit`, { method: "POST", body, headers: { "content-type": "application/json", ...(hash ? { "x-titlo-payment-hash": hash } : {}) }, signal: AbortSignal.timeout(270_000) });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> };
  }
}
