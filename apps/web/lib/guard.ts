// Checks every invoice before this phone pays it (C22, C28). The lender's node key, price and token come from the
// lender-signed agreement on CKB and are remembered on this phone, so a swapped invoice or a changed server cannot redirect the money.
import { invoiceProblems, type ParsedInvoice, type ScriptJson } from "@titlo/core";
import type { FiberNode } from "./fiber";

export interface PinnedTerms { tx: string; lenderKey: string; lenderNode: string; unitPrice: string; n: number; x0: string; udt: ScriptJson | null }
const KEY = (id: string) => `titlo:terms:${id.toLowerCase()}`;

/** The agreement's terms from CKB, signature checked. The first read is remembered; a later difference is an error. */
export async function pinnedTerms(id: string, agreementTx: string | undefined, lenderKey: string): Promise<PinnedTerms> {
  const saved = localStorage.getItem(KEY(id));
  if (saved) {
    const t = JSON.parse(saved) as PinnedTerms;
    if (t.lenderKey.toLowerCase() !== lenderKey.toLowerCase()) throw new Error("The lender's key is not the one this phone saved. Do not pay.");
    return t;
  }
  if (!agreementTx) throw new Error("The agreement is not on CKB yet. Wait a minute and try again.");
  const [{ ccc }, { readRecord }] = await Promise.all([import("@ckb-ccc/core"), import("@titlo/ckb")]);
  const r = await readRecord(new ccc.ClientPublicTestnet(), agreementTx, lenderKey);
  const b = r?.record as unknown as import("@titlo/ckb").AgreementBody | undefined;
  if (!r || r.kind !== "agreement" || !r.sigValid || b!.agreement_id.toLowerCase() !== id.toLowerCase()) throw new Error("The agreement on CKB could not be confirmed. Do not pay.");
  const t: PinnedTerms = { tx: agreementTx, lenderKey, lenderNode: b!.lender_node_pubkey, unitPrice: b!.unit_price, n: b!.n, x0: b!.x0, udt: b!.udt_type_script ?? null };
  localStorage.setItem(KEY(id), JSON.stringify(t));
  return t;
}

/** Parses the invoice with this phone's own node and lists every reason not to pay it. */
export async function checkInvoice(n: FiberNode, id: string, t: PinnedTerms, i: { invoice: string; units: number; nonce?: string; payment_hash?: string }): Promise<string[]> {
  let p: ParsedInvoice;
  try { p = (await n.invokeCommand("parse_invoice", [{ invoice: i.invoice }])).invoice; }
  catch { return ["its signature or text is damaged"]; }
  return invoiceProblems(p, { agreementId: id, lenderNodePubkey: t.lenderNode, unitPrice: BigInt(t.unitPrice), units: i.units, udt: t.udt, nonce: i.nonce, paymentHash: i.payment_hash });
}

/**
 * Safety test: a real signed invoice with the right words, days and amount, but paying this phone's own node instead
 * of the lender. Made locally; the check must refuse it and nothing is paid.
 */
export async function swappedInvoice(n: FiberNode, id: string, t: PinnedTerms, hex: (v: bigint) => string): Promise<{ invoice: string; units: number; payment_hash: string }> {
  const pre = "0x" + Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  const r = await n.invokeCommand("new_invoice", [{ amount: hex(BigInt(t.unitPrice)), description: `Titlo bike ${id.slice(0, 10)} units 1-1 (testnet) terms-v1`, currency: "Fibt", payment_preimage: pre,
    expiry: hex(3600n), hash_algorithm: "sha256", ...(t.udt ? { udt_type_script: t.udt } : {}) }]);
  return { invoice: r.invoice_address, units: 1, payment_hash: r.invoice.data.payment_hash };
}
