import { CoreError } from "./errors.js";
import { toHex32, toRpcHex, type Hex32 } from "./hex.js";
import { sha256 } from "./sha256.js";

/**
 * Builders for Fiber v0.10.1 `new_invoice` params (crates/fiber-lib/src/rpc/README.md L678-707).
 * Testnet only: currency is always "Fibt". Hash algorithm is always "sha256".
 */
export const CURRENCY = "Fibt" as const;
/** MIN_TLC_EXPIRY_DELTA = 1 epoch * 4 h * 2/3 (fiber/config.rs L54, Correction 1). */
export const MIN_FINAL_EXPIRY_DELTA_MS = 9_600_000;
/** MAX_PAYMENT_TLC_EXPIRY_LIMIT = 14 days (fiber/config.rs L58). */
export const MAX_FINAL_EXPIRY_DELTA_MS = 1_209_600_000;

export interface Script {
  code_hash: Hex32;
  hash_type: "type" | "data" | "data1" | "data2";
  args: `0x${string}`;
}

export interface NewInvoiceParams {
  amount: `0x${string}`;
  currency: typeof CURRENCY;
  description?: string;
  payment_preimage?: Hex32;
  payment_hash?: Hex32;
  expiry?: `0x${string}`;
  final_expiry_delta?: `0x${string}`;
  udt_type_script?: Script;
  hash_algorithm: "sha256";
  /**
   * Always true for Titlo invoices: Fiber v0.10.1 only accepts payer `hop_hints` for invoices with this
   * feature (crates/fiber-lib/src/fiber/payment.rs L512-519). Browser nodes need the hub->lender hop hint
   * until their gossip graph has synced. Build-log Correction 13.
   */
  allow_trampoline_routing: true;
}

interface Common {
  /** Amount in shannons (CKB) or UDT base units. */
  amount: bigint;
  description?: string;
  /** Seconds. */
  expirySec?: number;
  /** Milliseconds; must be within [MIN, MAX]. */
  finalExpiryDeltaMs?: number;
  udtTypeScript?: Script;
}

function common(c: Common) {
  if (c.amount <= 0n) throw new CoreError("invalid_input", "amount must be positive", { amount: c.amount.toString() });
  const out: Omit<NewInvoiceParams, "payment_preimage" | "payment_hash"> = {
    amount: toRpcHex(c.amount),
    currency: CURRENCY,
    hash_algorithm: "sha256",
    allow_trampoline_routing: true,
  };
  if (c.description !== undefined) out.description = c.description;
  if (c.expirySec !== undefined) {
    if (!Number.isSafeInteger(c.expirySec) || c.expirySec < 1) throw new CoreError("invalid_input", "expirySec must be a positive integer");
    out.expiry = toRpcHex(c.expirySec);
  }
  if (c.finalExpiryDeltaMs !== undefined) {
    const d = c.finalExpiryDeltaMs;
    if (!Number.isSafeInteger(d) || d < MIN_FINAL_EXPIRY_DELTA_MS || d > MAX_FINAL_EXPIRY_DELTA_MS)
      throw new CoreError("invalid_input", `final_expiry_delta must be within [${MIN_FINAL_EXPIRY_DELTA_MS}, ${MAX_FINAL_EXPIRY_DELTA_MS}] ms`, { finalExpiryDeltaMs: d });
    out.final_expiry_delta = toRpcHex(d);
  }
  if (c.udtTypeScript) out.udt_type_script = c.udtTypeScript;
  return out;
}

/**
 * Normal chain invoice: preimage = x_{last+k}. Asserts SHA256(preimage) == expectedPaymentHash
 * (= x_{last+k-1}) before returning, as required by CLAUDE.md §6.1.
 */
export async function chainInvoiceParams(
  c: Common & { preimage: Hex32; expectedPaymentHash: Hex32 },
): Promise<NewInvoiceParams> {
  const pre = toHex32(c.preimage, "preimage");
  const expected = toHex32(c.expectedPaymentHash, "expectedPaymentHash");
  const actual = await sha256(pre);
  if (actual !== expected)
    throw new CoreError("hash_mismatch", "SHA256(preimage) does not equal the expected payment hash", { expected, actual });
  return { ...common(c), payment_preimage: pre };
}

/** Hold invoice: only the payment hash is given; the lender later settles with the link or cancels. */
export function holdInvoiceParams(c: Common & { paymentHash: Hex32 }): NewInvoiceParams {
  return { ...common(c), payment_hash: toHex32(c.paymentHash, "paymentHash") };
}

/** amount = units × unit price (CLAUDE.md §6.1). */
export function priceFor(units: number, unitPrice: bigint): bigint {
  if (!Number.isSafeInteger(units) || units < 1) throw new CoreError("invalid_input", "units must be a positive integer");
  if (unitPrice <= 0n) throw new CoreError("invalid_input", "unit price must be positive");
  return BigInt(units) * unitPrice;
}
