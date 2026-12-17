import { CoreError } from "./errors.js";

/**
 * Chain ledger for one agreement. Invariant: `last` (highest revealed link index) == units paid.
 *
 * An invoice for k units reveals x_{last+k}; its Fiber payment_hash is SHA256(x_{last+k}) = x_{last+k-1}.
 * So we identify every invoice by its *hash index* h (payment_hash = x_h, preimage = x_{h+1}).
 * Fiber refuses any payment_hash it has stored before ("invoice already exists"), even after
 * cancel (Phase 0 + gate (e)), so every issued hash index is burnt forever.
 */
export interface ChainState {
  readonly n: number;
  readonly last: number;
  /** Hash indices ever issued (paid, cancelled, expired or still open). */
  readonly issued: readonly number[];
}

export interface InvoicePlan {
  units: number;
  /** Index of the link revealed when paid (the invoice preimage). */
  preimageIndex: number;
  /** Index of the link used as payment_hash. */
  hashIndex: number;
}

export function newChainState(n: number): ChainState {
  if (!Number.isSafeInteger(n) || n < 1) throw new CoreError("invalid_input", "N must be a positive integer", { n });
  return { n, last: 0, issued: [] };
}

function remaining(s: ChainState) {
  return s.n - s.last;
}

/** Plan a normal (preimage-known) invoice for k units. Throws if its hash was used before. */
export function planInvoice(s: ChainState, units: number): InvoicePlan {
  if (!Number.isSafeInteger(units) || units < 1) throw new CoreError("invalid_input", "units must be a positive integer", { units });
  if (units > remaining(s)) throw new CoreError("chain_exhausted", `only ${remaining(s)} units remain`, { units, remaining: remaining(s) });
  const hashIndex = s.last + units - 1;
  if (s.issued.includes(hashIndex))
    throw new CoreError("invoice_exists", `payment hash x_${hashIndex} was already used; request at least ${minUnits(s)} units`, {
      hashIndex,
      minUnits: minUnits(s),
    });
  return { units, preimageIndex: s.last + units, hashIndex };
}

/** Hold invoice for the next single unit: payment_hash = x_last, settled by revealing x_{last+1}. */
export function planHold(s: ChainState): InvoicePlan {
  return planInvoice(s, 1);
}

/** Smallest unit count whose hash index is still unused (e.g. 2 after a cancelled hold). */
export function minUnits(s: ChainState): number {
  for (let k = 1; k <= remaining(s); k++) if (!s.issued.includes(s.last + k - 1)) return k;
  throw new CoreError("chain_exhausted", "no units remain", { last: s.last, n: s.n });
}

/** Record that an invoice was created on the node (burns its hash). */
export function markIssued(s: ChainState, p: InvoicePlan): ChainState {
  if (s.issued.includes(p.hashIndex)) throw new CoreError("invoice_exists", `x_${p.hashIndex} already issued`, { hashIndex: p.hashIndex });
  return { ...s, issued: [...s.issued, p.hashIndex].sort((a, b) => a - b) };
}

/** Record a successful payment of plan p; `last` advances by p.units. */
export function applyPaid(s: ChainState, p: InvoicePlan): ChainState {
  if (!s.issued.includes(p.hashIndex)) throw new CoreError("invalid_input", "invoice was never issued", { hashIndex: p.hashIndex });
  if (p.preimageIndex !== s.last + p.units)
    throw new CoreError("invalid_input", `stale plan: expected preimage x_${s.last + p.units}, got x_${p.preimageIndex}`, {
      last: s.last,
      plan: p,
    });
  return { ...s, last: p.preimageIndex };
}
