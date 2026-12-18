/**
 * Hire-Purchase Act (Nigeria, Cap H4) computations from receipts. Facts and arithmetic only — no legal advice.
 * Product source: docs/product.md ("The law protects buyers…", "Payment modes and refunds").
 *  - s.6: signed statement of payments — amount paid; amount due and unpaid (each unpaid instalment with due date);
 *         amount still to become payable (future instalments with due dates).
 *         Compared with the published s.6(1) on 18 Dec 2026 (build-log), not by counsel. The request must be in writing, with 20 kobo.
 *  - s.1: motor vehicles at any price; other goods only up to a hire-purchase price of 2,000 naira.
 *  - s.9: once half of the hire-purchase price is paid or tendered (three-fifths for motor vehicles), the owner
 *         cannot recover the goods without a court order.
 *  - s.9(2): a recovery without a court order ends the agreement and the hirer may recover all sums paid
 *         (product doc, citing Adesanya v Balogun). Computed as deposit + instalments received − refunds already made.
 * Schedule: one instalment per day, the first due on the start day (acceptance), as in the API's arrears.
 */
import { CoreError } from "./errors";

export interface Threshold { num: number; den: number }
export interface StatementInput {
  n: number;
  unitPrice: bigint;
  deposit: bigint;
  hpPrice: bigint;
  cashPrice: bigint;
  threshold: Threshold;
  /** ms since epoch: day 1 is due on this day. */
  start: number;
  /** ms since epoch: the statement's "as of" time. */
  asOf: number;
  /** Units covered by receipts (chain links revealed and paid). */
  unitsPaid: number;
  receipts: { j: number; units: number; amount: bigint; at: string }[];
  /** Successful refunds back to the buyer (hold cancels never reached the lender, so they are not here). */
  refunds: { amount: bigint; at: string; reason: string }[];
  tenders: { amount: bigint; at: string; method: string }[];
  graceDays: number;
}

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function check(i: StatementInput) {
  if (!Number.isSafeInteger(i.n) || i.n < 1) throw new CoreError("invalid_input", "n must be a positive integer");
  if (i.threshold.den <= 0 || i.threshold.num <= 0 || i.threshold.num > i.threshold.den) throw new CoreError("invalid_input", "bad threshold");
  if (i.unitsPaid < 0 || i.unitsPaid > i.n) throw new CoreError("invalid_input", "unitsPaid out of range");
  if (i.graceDays < 0) throw new CoreError("invalid_input", "graceDays must be >= 0");
  if (i.deposit + BigInt(i.n) * i.unitPrice !== i.hpPrice) throw new CoreError("invalid_input", "deposit + n × unitPrice must equal hpPrice");
}

export function totals(i: StatementInput) {
  const instalments = i.receipts.reduce((s, r) => s + r.amount, 0n);
  const refunded = i.refunds.reduce((s, r) => s + r.amount, 0n);
  const tendered = i.tenders.reduce((s, t) => s + t.amount, 0n);
  const paid = i.deposit + instalments - refunded;
  return { instalments, refunded, tendered, paid: paid < 0n ? 0n : paid };
}

/** s.9: paid or tendered ≥ threshold × hire-purchase price. Integer arithmetic (no rounding). */
export function s9Status(i: StatementInput) {
  check(i);
  const t = totals(i);
  const paidOrTendered = t.paid + t.tendered;
  const num = BigInt(i.threshold.num), den = BigInt(i.threshold.den);
  const reached = paidOrTendered * den >= i.hpPrice * num;
  const byReceipts = t.paid * den >= i.hpPrice * num;
  // smallest amount A with A * den >= hp * num
  const thresholdAmount = (i.hpPrice * num + den - 1n) / den;
  return {
    threshold: `${i.threshold.num}/${i.threshold.den}`,
    threshold_amount: thresholdAmount,
    paid: t.paid,
    tendered: t.tendered,
    paid_or_tendered: paidOrTendered,
    reached,
    reached_by_receipts_alone: byReceipts,
    shortfall: reached ? 0n : thresholdAmount - paidOrTendered,
    percent_of_hp_price: Number((paidOrTendered * 10_000n) / i.hpPrice) / 100,
    consequence: reached ? "court_order_required" : "not_yet_protected",
  };
}

/** s.9(2): what the hirer may recover if the goods are taken without a court order after s.9 protection. */
export function s92Refund(i: StatementInput) {
  const s9 = s9Status(i);
  const t = totals(i);
  return {
    applies_if_repossessed_without_court_order: s9.reached,
    recoverable: t.paid,
    breakdown: { deposit: i.deposit, instalments_received: t.instalments, less_refunds_already_made: t.refunded },
    note: "Tendered amounts count towards protection but were not received, so they are not part of the refund.",
  };
}

/** s.6: amount paid; instalments due and unpaid (with due dates); instalments still to become payable. */
export function s6Statement(i: StatementInput, maxListed = 60) {
  check(i);
  const t = totals(i);
  const elapsedDays = Math.max(0, Math.floor((i.asOf - i.start) / DAY) + 1);
  const dueUnits = Math.min(i.n, Math.max(0, elapsedDays - i.graceDays));
  const unpaid: { instalment: number; due_date: string; amount: bigint }[] = [];
  for (let k = i.unitsPaid + 1; k <= dueUnits; k++) unpaid.push({ instalment: k, due_date: isoDay(i.start + (k - 1 + i.graceDays) * DAY), amount: i.unitPrice });
  const futureFrom = Math.max(dueUnits, i.unitsPaid) + 1;
  const futureCount = Math.max(0, i.n - futureFrom + 1);
  const future = Array.from({ length: Math.min(futureCount, maxListed) }, (_, x) => {
    const k = futureFrom + x;
    return { instalment: k, due_date: isoDay(i.start + (k - 1 + i.graceDays) * DAY), amount: i.unitPrice };
  });
  return {
    as_of: new Date(i.asOf).toISOString(),
    schedule: "one instalment per day; instalment 1 due on the start day; grace days shift later instalments",
    a_amount_paid: { total: t.paid, deposit: i.deposit, instalments: t.instalments, refunds_deducted: t.refunded, receipts: i.receipts.map((r) => ({ ...r })) },
    b_due_and_unpaid: { count: unpaid.length, total: BigInt(unpaid.length) * i.unitPrice, instalments: unpaid.slice(0, maxListed), listed: Math.min(unpaid.length, maxListed) },
    c_to_become_payable: {
      count: futureCount, total: BigInt(futureCount) * i.unitPrice, instalment_amount: i.unitPrice,
      first_due: futureCount ? isoDay(i.start + (futureFrom - 1 + i.graceDays) * DAY) : null,
      last_due: futureCount ? isoDay(i.start + (i.n - 1 + i.graceDays) * DAY) : null,
      instalments: future, listed: future.length,
    },
    tenders: i.tenders.map((x) => ({ ...x })),
    hp_price: i.hpPrice, cash_price: i.cashPrice, cost_of_credit: i.hpPrice - i.cashPrice,
    balance_of_hp_price: i.hpPrice > t.paid ? i.hpPrice - t.paid : 0n,
  };
}
