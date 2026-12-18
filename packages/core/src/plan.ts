import { CoreError } from "./errors";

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

/**
 * Burnt-slot index of a k-unit invoice. v1: payment_hash = x_{last+k-1} (hash index). v2: payment_hash = SHA256(x_{last+k}),
 * identified by its preimage index last+k (a v2 payment hash is not a chain link).
 */
const slot = (s: ChainState, k: number, v: 1 | 2) => (v === 2 ? s.last + k : s.last + k - 1);

/** Plan a normal (preimage-known) invoice for k units. Throws if its hash was used before. */
export function planInvoice(s: ChainState, units: number, v: 1 | 2 = 2): InvoicePlan {
  if (!Number.isSafeInteger(units) || units < 1) throw new CoreError("invalid_input", "units must be a positive integer", { units });
  if (units > remaining(s)) throw new CoreError("chain_exhausted", `only ${remaining(s)} units remain`, { units, remaining: remaining(s) });
  const hashIndex = slot(s, units, v);
  if (s.issued.includes(hashIndex))
    throw new CoreError("invoice_exists", `payment hash for slot ${hashIndex} was already used; request at least ${minUnits(s, v)} units`, {
      hashIndex,
      minUnits: minUnits(s, v),
    });
  return { units, preimageIndex: s.last + units, hashIndex };
}

/**
 * v1 only (legacy): hold for the next unit with payment_hash = x_last. v2 holds use independent random payment hashes
 * and never touch the chain (security review pt 3); the link is credited only after verified settlement (applyCredit).
 */
export function planHold(s: ChainState): InvoicePlan {
  return planInvoice(s, 1, 1);
}

/** v2: credit k units after a settled conditional (hold) payment. No chain hash was issued for it. */
export function applyCredit(s: ChainState, units: number, expectedPreimageIndex: number): ChainState {
  if (!Number.isSafeInteger(units) || units < 1) throw new CoreError("invalid_input", "units must be a positive integer", { units });
  if (expectedPreimageIndex !== s.last + units)
    throw new CoreError("invalid_input", `stale credit: expected link ${s.last + units}, got ${expectedPreimageIndex}`, { last: s.last, units });
  if (s.last + units > s.n) throw new CoreError("chain_exhausted", "credit beyond N", { last: s.last, units, n: s.n });
  return { ...s, last: s.last + units };
}

/** Smallest unit count whose hash index is still unused (e.g. 2 after a cancelled hold). */
export function minUnits(s: ChainState, v: 1 | 2 = 2): number {
  for (let k = 1; k <= remaining(s); k++) if (!s.issued.includes(slot(s, k, v))) return k;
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
