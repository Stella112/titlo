/**
 * Checks an invoice before the buyer pays it (C22, C28). Input is what the buyer's own Fiber node returns from
 * parse_invoice (v0.10.1), which already rejects an invoice whose signature does not match its payee key.
 * The expected values come from the lender-signed agreement on CKB, not from whoever handed over the invoice.
 */
export interface ScriptJson { code_hash: string; hash_type: string; args: string }
export interface ParsedInvoice {
  currency: string; amount: string | null; signature: string | null;
  data: { timestamp: string; payment_hash: string; attrs: Record<string, unknown>[] };
}
export interface InvoiceTerms {
  agreementId: string; lenderNodePubkey: string; unitPrice: bigint; units: number;
  /** Token of the agreement; null = CKB. */
  udt: ScriptJson | null;
  /** Present on instalment invoices; a held payment has none. */
  nonce?: string; paymentHash?: string;
}
/** Version of the agreement terms, written in every invoice description. */
export const TERMS_VERSION = "terms-v1";
const HASH_TYPE: Record<string, number> = { data: 0, type: 1, data1: 2, data2: 4 };
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255].map((b) => b.toString(16).padStart(2, "0")).join("");

/** CKB molecule encoding of a Script table, as hex. */
export function scriptToHex(s: ScriptJson): string {
  const args = s.args.slice(2), t = HASH_TYPE[s.hash_type];
  if (t === undefined) throw new Error(`unknown hash_type ${s.hash_type}`);
  const total = 16 + 32 + 1 + 4 + args.length / 2;
  return ("0x" + le32(total) + le32(16) + le32(48) + le32(49) + s.code_hash.slice(2) + t.toString(16).padStart(2, "0") + le32(args.length / 2) + args).toLowerCase();
}

/** Every reason not to pay. An empty list means the invoice is the one the buyer asked for. */
export function invoiceProblems(p: ParsedInvoice, t: InvoiceTerms, now = Date.now(), minLeftMs = 30_000): string[] {
  const out: string[] = [];
  const attr = (k: string) => p.data.attrs.find((a) => k in a)?.[k];
  const same = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
  if (!p.signature) out.push("it is not signed");
  if (!same(attr("payee_public_key"), t.lenderNodePubkey)) out.push("it pays someone other than your lender");
  if (p.currency !== "Fibt") out.push("it is not for the Fiber testnet");
  const udt = attr("udt_script");
  if (t.udt ? !same(udt, scriptToHex(t.udt)) : udt !== undefined) out.push("it asks for a different token");
  if (p.amount === null || BigInt(p.amount) !== t.unitPrice * BigInt(t.units)) out.push("the amount is not the price of the days you chose");
  const seconds = attr("expiry_time");
  if (typeof seconds !== "string" || Number(BigInt(p.data.timestamp)) + Number(BigInt(seconds)) * 1000 < now + minLeftMs) out.push("it has expired or is about to");
  const d = String(attr("description") ?? ""), range = /units (\d+)-(\d+)/.exec(d);
  if (!d.includes(t.agreementId.slice(0, 10)) || !d.includes(TERMS_VERSION)) out.push("it is for a different agreement");
  if (!range || Number(range[2]) - Number(range[1]) + 1 !== t.units) out.push("it names a different number of days");
  if (t.nonce && !d.toLowerCase().includes(t.nonce.toLowerCase())) out.push("its one-time code does not match");
  if (t.paymentHash && !same(p.data.payment_hash, t.paymentHash)) out.push("its payment hash does not match");
  if (attr("hash_algorithm") !== "sha256") out.push("it uses the wrong hash, so it would not give a receipt");
  return out;
}

export interface PlainTerms { payee: string; amount: bigint; udt: ScriptJson | null; paymentHash?: string; /** Words the description must contain. */ mentions?: string[] }
/** The same checks for payments that are not instalments: a paid audit, metered units, a care step. */
export function plainInvoiceProblems(p: ParsedInvoice, t: PlainTerms, now = Date.now(), minLeftMs = 30_000): string[] {
  const out: string[] = [];
  const attr = (k: string) => p.data.attrs.find((a) => k in a)?.[k];
  const same = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
  if (!p.signature) out.push("it is not signed");
  if (!same(attr("payee_public_key"), t.payee)) out.push("it pays someone else");
  if (p.currency !== "Fibt") out.push("it is not for the Fiber testnet");
  const udt = attr("udt_script");
  if (t.udt ? !same(udt, scriptToHex(t.udt)) : udt !== undefined) out.push("it asks for a different token");
  if (p.amount === null || BigInt(p.amount) !== t.amount) out.push("the amount is not the price you were given");
  const seconds = attr("expiry_time");
  if (typeof seconds !== "string" || Number(BigInt(p.data.timestamp)) + Number(BigInt(seconds)) * 1000 < now + minLeftMs) out.push("it has expired or is about to");
  const d = String(attr("description") ?? "").toLowerCase();
  if ((t.mentions ?? []).some((m) => !d.includes(m.toLowerCase()))) out.push("it is for something else");
  if (t.paymentHash && !same(p.data.payment_hash, t.paymentHash)) out.push("its payment hash does not match");
  return out;
}
