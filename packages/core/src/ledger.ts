import { CoreError } from "./errors";

/**
 * Reconciled ownership ledger (security review pt 2). Payment receipts prove that money moved; ownership progress
 * is credits (settled payments) minus debits (refunds of settled payments). Device access and Protected status are
 * derived from this ledger, never from a raw receipt.
 */
export interface LedgerEntry { kind: "credit" | "debit"; units: number; ref: string; at: string }
export interface Reconciled { credited: number; debited: number; net: number }

export function reconcile(entries: readonly LedgerEntry[], n: number): Reconciled {
  let credited = 0, debited = 0;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.units) || e.units < 0) throw new CoreError("invalid_input", "ledger units must be non-negative integers", { e });
    if (e.kind === "credit") credited += e.units; else debited += e.units;
  }
  if (debited > credited) throw new CoreError("invalid_input", "refunded more units than were credited", { credited, debited });
  return { credited, debited, net: Math.min(n, credited - debited) };
}

const DAY = 86_400_000;
/**
 * Device access end after reconciliation: each credited unit buys one day from max(now, previous end); a debit removes
 * days, never below `now` (days already used cannot be clawed back by the controller).
 */
export function accessUntil(prev: number, now: number, delta: { creditUnits?: number; debitUnits?: number }): number {
  let t = prev;
  if (delta.creditUnits) t = Math.max(now, t) + delta.creditUnits * DAY;
  if (delta.debitUnits) t = Math.max(now, t - delta.debitUnits * DAY);
  return t;
}
