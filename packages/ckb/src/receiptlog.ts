import { ccc } from "@ckb-ccc/core";
import { sha256Bytes, bytesToHex } from "@titlo/core";
import { canonicalJson } from "./records";

/**
 * Signed, linked receipt log (build spec C2/C13). One append-only list of events per agreement. Each event is signed by
 * the lender's CKB key and carries the SHA-256 of the previous signed event, so an entry cannot be changed, dropped
 * from the middle or reordered without breaking the log. A refund is a new event; nothing is ever removed.
 * `key` makes recording idempotent: the same payment or refund can be recorded once only.
 */
export const RECEIPT_TYPES = ["deposit", "paid", "held", "cancelled", "expired", "refunded", "rebated", "attempt_refused"] as const;
export type ReceiptType = (typeof RECEIPT_TYPES)[number];
/** Where the money goes, in integer base units (decimal strings). Buckets sum to `amount`, or to 0 when nothing settled. */
export interface Allocation { ownership: string; deposit: string; maintenance: string; fees: string; refund: string; rebate: string }
export const allocate = (p: Partial<Allocation>): Allocation => ({ ownership: "0", deposit: "0", maintenance: "0", fees: "0", refund: "0", rebate: "0", ...p });

export interface ReceiptEvent {
  v: "titlo-receipt-v1";
  agreement_id: string;
  /** Terms this receipt belongs to: chain version and x0. */
  agreement_version: string;
  seq: number;
  type: ReceiptType;
  key: string;
  payment_hash: string | null;
  amount: string;
  currency: "CKB" | "tNGN";
  units: number;
  allocation: Allocation;
  at: string;
  /** SHA-256 of the previous signed event; null for the first. */
  prev: string | null;
}
export interface SignedReceiptEvent extends ReceiptEvent { lender_sig: { signature: string; identity: string; signType: string } }

export const receiptMessage = (e: ReceiptEvent) => `titlo-receipt-v1:${canonicalJson(e)}`;
export const receiptHash = async (e: SignedReceiptEvent) => bytesToHex(await sha256Bytes(new TextEncoder().encode(canonicalJson(e))));

export async function signReceiptEvent(signer: ccc.Signer, e: ReceiptEvent): Promise<SignedReceiptEvent> {
  const s = await signer.signMessage(receiptMessage(e));
  return { ...e, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}

const SETTLED: Partial<Record<ReceiptType, keyof Allocation>> = { deposit: "deposit", paid: "ownership", refunded: "refund", rebated: "rebate" };

/** Signatures, signer, agreement, order, links and allocation sums. Truncation at the end is visible only against `expectedLast`. */
export async function verifyReceiptLog(log: readonly SignedReceiptEvent[], lenderPubkey: string, agreementId: string, expectedLast?: string): Promise<{ ok: boolean; count: number; reason?: string; units: number }> {
  let prev: string | null = null, units = 0;
  const keys = new Set<string>();
  const bad = (i: number, reason: string) => ({ ok: false, count: i, reason: `entry ${i + 1}: ${reason}`, units });
  for (const [i, ev] of log.entries()) {
    const { lender_sig, ...e } = ev;
    if (e.v !== "titlo-receipt-v1" || e.agreement_id.toLowerCase() !== agreementId.toLowerCase()) return bad(i, "belongs to another agreement");
    if (e.seq !== i + 1 || e.prev !== prev) return bad(i, "does not follow the previous entry");
    if (keys.has(e.key)) return bad(i, "duplicate entry");
    keys.add(e.key);
    const sum = Object.values(e.allocation).reduce((s, x) => s + BigInt(x), 0n);
    const bucket = SETTLED[e.type];
    if (sum !== (bucket ? BigInt(e.amount) : 0n) || (bucket && e.allocation[bucket] !== e.amount)) return bad(i, "allocation does not match the amount");
    if (!lender_sig || lender_sig.identity.toLowerCase() !== lenderPubkey.toLowerCase()) return bad(i, "not signed by this agreement's lender");
    let ok = false;
    try { ok = await ccc.Signer.verifyMessage(receiptMessage(e), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { ok = false; }
    if (!ok) return bad(i, "signature does not verify");
    if (e.type === "paid") units += e.units; else if (e.type === "refunded") units -= e.units;
    prev = await receiptHash(ev);
  }
  if (expectedLast && expectedLast !== prev) return { ok: false, count: log.length, reason: "the log is missing its latest entries", units };
  return { ok: true, count: log.length, units };
}
