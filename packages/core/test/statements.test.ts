import { describe, expect, it } from "vitest";
import { s6Statement, s92Refund, s9Status, type StatementInput } from "../src/statements";

const D = 86_400_000;
const start = Date.UTC(2026, 11, 1);
const base = (o: Partial<StatementInput> = {}): StatementInput => ({
  n: 10, unitPrice: 100n, deposit: 200n, hpPrice: 1200n, cashPrice: 1000n, threshold: { num: 1, den: 2 },
  start, asOf: start + 4 * D + 1000, unitsPaid: 3,
  receipts: [{ j: 3, units: 3, amount: 300n, at: "2026-12-02T10:00:00Z" }], refunds: [], tenders: [], graceDays: 0, ...o,
});

describe("s.9 status", () => {
  it("not reached below half; shortfall exact", () => {
    const s = s9Status(base());
    expect(s.paid).toBe(500n); expect(s.threshold_amount).toBe(600n);
    expect(s.reached).toBe(false); expect(s.shortfall).toBe(100n); expect(s.consequence).toBe("not_yet_protected");
  });
  it("reached exactly at half", () => {
    const s = s9Status(base({ unitsPaid: 4, receipts: [{ j: 4, units: 4, amount: 400n, at: "x" }] }));
    expect(s.reached).toBe(true); expect(s.consequence).toBe("court_order_required"); expect(s.percent_of_hp_price).toBe(50);
  });
  it("tender counts towards protection (paid or tendered), but not as receipts", () => {
    const s = s9Status(base({ tenders: [{ amount: 100n, at: "x", method: "fiber_refused" }] }));
    expect(s.reached).toBe(true); expect(s.reached_by_receipts_alone).toBe(false);
  });
  it("vehicles need three-fifths; threshold amount rounds up", () => {
    const s = s9Status(base({ threshold: { num: 3, den: 5 }, unitsPaid: 4, receipts: [{ j: 4, units: 4, amount: 400n, at: "x" }] }));
    expect(s.threshold_amount).toBe(720n); expect(s.reached).toBe(false);
    const odd = s9Status(base({ n: 3, unitPrice: 1n, deposit: 0n, hpPrice: 3n, cashPrice: 3n, threshold: { num: 1, den: 2 }, unitsPaid: 1, receipts: [{ j: 1, units: 1, amount: 1n, at: "x" }] }));
    expect(odd.threshold_amount).toBe(2n); expect(odd.reached).toBe(false);
  });
  it("refunds reduce what counts as paid", () => {
    const s = s9Status(base({ unitsPaid: 4, receipts: [{ j: 4, units: 4, amount: 400n, at: "x" }], refunds: [{ amount: 100n, at: "x", reason: "return" }] }));
    expect(s.paid).toBe(500n); expect(s.reached).toBe(false);
  });
  it("rejects inconsistent terms", () => {
    expect(() => s9Status(base({ hpPrice: 999n }))).toThrow();
    expect(() => s9Status(base({ threshold: { num: 3, den: 2 } }))).toThrow();
  });
});

describe("s.9(2) refund", () => {
  it("is everything received less refunds already made; tenders excluded", () => {
    const r = s92Refund(base({ unitsPaid: 6, receipts: [{ j: 6, units: 6, amount: 600n, at: "x" }], refunds: [{ amount: 50n, at: "x", reason: "rebate" }], tenders: [{ amount: 100n, at: "x", method: "m" }] }));
    expect(r.recoverable).toBe(750n); expect(r.applies_if_repossessed_without_court_order).toBe(true);
  });
});

describe("s.6 statement", () => {
  it("splits paid / due-and-unpaid / future with due dates", () => {
    const s = s6Statement(base()); // day 5 of schedule, 3 paid
    expect(s.a_amount_paid.total).toBe(500n);
    expect(s.b_due_and_unpaid.instalments.map((x) => [x.instalment, x.due_date])).toEqual([[4, "2026-12-04"], [5, "2026-12-05"]]);
    expect(s.b_due_and_unpaid.total).toBe(200n);
    expect(s.c_to_become_payable.count).toBe(5); expect(s.c_to_become_payable.first_due).toBe("2026-12-06"); expect(s.c_to_become_payable.last_due).toBe("2026-12-10");
    expect(s.balance_of_hp_price).toBe(700n); expect(s.cost_of_credit).toBe(200n);
  });
  it("grace days push instalments later", () => {
    const s = s6Statement(base({ graceDays: 2 }));
    expect(s.b_due_and_unpaid.count).toBe(0); expect(s.c_to_become_payable.first_due).toBe("2026-12-06");
  });
  it("prepaid ahead: nothing due, future starts after the paid units", () => {
    const s = s6Statement(base({ unitsPaid: 8, receipts: [{ j: 8, units: 8, amount: 800n, at: "x" }] }));
    expect(s.b_due_and_unpaid.count).toBe(0); expect(s.c_to_become_payable.count).toBe(2); expect(s.c_to_become_payable.instalments[0]!.instalment).toBe(9);
  });
  it("completed: nothing due or to come", () => {
    const s = s6Statement(base({ unitsPaid: 10, asOf: start + 30 * D, receipts: [{ j: 10, units: 10, amount: 1000n, at: "x" }] }));
    expect(s.b_due_and_unpaid.count + s.c_to_become_payable.count).toBe(0); expect(s.balance_of_hp_price).toBe(0n);
  });
  it("caps long lists", () => {
    const s = s6Statement(base({ n: 730, hpPrice: 200n + 73000n, cashPrice: 50000n, unitsPaid: 0, receipts: [], asOf: start + 100 * D }), 60);
    expect(s.b_due_and_unpaid.count).toBe(101); expect(s.b_due_and_unpaid.listed).toBe(60); expect(s.c_to_become_payable.listed).toBe(60);
  });
});
