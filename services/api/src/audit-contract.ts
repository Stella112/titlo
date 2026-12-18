import { z } from "zod";

/**
 * Contract auditor, the part that decides (build spec 6.7, 7b P0). The AI only reads: it returns clauses and figures,
 * each with a quote from the contract. This file checks every quote against the text, drops what is not there, and
 * does all the arithmetic itself in integer minor units. No number in the result was calculated by the AI.
 */
export const FREQ_DAYS = { daily: 1, weekly: 7, biweekly: 14, monthly: 30 } as const;
const money = z.object({ amount: z.number().nonnegative().max(1e13), quote: z.string().max(600) }).nullable();
export const extractionSchema = z.object({
  asset_type: z.enum(["motor_vehicle", "other", "unknown"]),
  currency: z.string().max(12),
  cash_price: money, deposit: money, instalment_amount: money,
  instalment_count: z.object({ count: z.number().int().positive().max(5000), quote: z.string().max(600) }).nullable(),
  frequency: z.object({ value: z.enum(["daily", "weekly", "biweekly", "monthly"]), quote: z.string().max(600) }).nullable(),
  fees: z.array(z.object({ label: z.string().max(120), amount: z.number().nonnegative().max(1e13), times: z.number().int().positive().max(5000), mandatory: z.boolean(), quote: z.string().max(600) })).max(20),
  stated_total: money, stated_finance_charge: money,
  clauses: z.array(z.object({ topic: z.enum(["repossession", "deposit_forfeiture", "statement_refusal", "termination", "price_change", "rights_waiver", "late_penalty", "ownership_transfer", "remote_lock", "other"]), concern: z.enum(["none", "check", "serious"]), why: z.string().max(400), quote: z.string().max(900) })).max(20),
});
export type Extraction = z.infer<typeof extractionSchema>;

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
/** Every number written in a quote: 1,250,000 / 1 250 000.50 / 1.2m / 3500. */
export function numbersIn(q: string): number[] {
  return [...norm(q).matchAll(/\d{1,3}(?:[, ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)].map((m) => {
    const n = Number(m[0].replace(/[, ]/g, "")), tail = norm(q).slice(m.index! + m[0].length);
    return /^\s?(m|million)\b/.test(tail) ? n * 1e6 : /^\s?(k|thousand)\b/.test(tail) ? n * 1e3 : n;
  });
}
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, eighteen: 18, twenty: 20, "twenty-four": 24, thirty: 30, "thirty-six": 36, "forty-eight": 48 };

export interface Finding { level: "problem" | "check" | "info"; title: string; detail: string; quote?: string }
const cents = (n: number) => Math.round(n * 100);

export function auditExtraction(text: string, raw: Extraction) {
  const doc = norm(text);
  const dropped: string[] = [];
  const quoted = (q: string) => norm(q).length >= 3 && doc.includes(norm(q));
  const grounded = <T extends { quote: string }>(label: string, v: T | null, value?: number): T | null => {
    if (!v) return null;
    const hasNumber = value === undefined || numbersIn(v.quote).some((x) => Math.abs(x - value) < 0.005) || Object.entries(WORDS).some(([w, n]) => n === value && new RegExp(`\\b${w}\\b`).test(norm(v.quote)));
    if (quoted(v.quote) && hasNumber) return v;
    dropped.push(label);
    return null;
  };
  const cash = grounded("cash price", raw.cash_price, raw.cash_price?.amount);
  const deposit = grounded("deposit", raw.deposit, raw.deposit?.amount);
  const inst = grounded("instalment amount", raw.instalment_amount, raw.instalment_amount?.amount);
  const count = grounded("number of instalments", raw.instalment_count, raw.instalment_count?.count);
  const freq = grounded("payment frequency", raw.frequency);
  const total = grounded("stated total price", raw.stated_total, raw.stated_total?.amount);
  const charge = grounded("stated finance charge", raw.stated_finance_charge, raw.stated_finance_charge?.amount);
  // A repeat count must be written in the quote or equal the instalment count; otherwise the fee is listed but not added up.
  const fees = raw.fees.filter((f) => grounded(`fee: ${f.label}`, f, f.amount)).map((f) =>
    f.times === 1 || f.times === count?.count || numbersIn(f.quote).includes(f.times) ? f : { ...f, times: 1, mandatory: false, label: `${f.label} (how often is unclear)` });
  const clauses = raw.clauses.filter((c) => grounded(`clause: ${c.topic}`, c));
  const findings: Finding[] = [];
  const fmt = (c: number) => `${raw.currency || ""} ${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`.trim();

  const must = fees.filter((f) => f.mandatory);
  const feeTotal = must.reduce((s, f) => s + cents(f.amount) * f.times, 0);
  const instTotal = inst && count ? cents(inst.amount) * count.count : null;
  const dep = deposit ? cents(deposit.amount) : 0;
  const computed = instTotal === null ? null : dep + instTotal + feeTotal;
  const credit = computed !== null && cash ? computed - cents(cash.amount) : null;
  const steps = instTotal === null ? [] : [
    ...(deposit ? [{ label: "Deposit", amount: dep / 100 }] : []),
    { label: `${count!.count} instalments x ${fmt(cents(inst!.amount))}`, amount: instTotal / 100 },
    ...must.map((f) => ({ label: f.times > 1 ? `${f.label} x ${f.times}` : f.label, amount: (cents(f.amount) * f.times) / 100 })),
  ];

  if (computed !== null && total) {
    const d = computed - cents(total.amount);
    if (Math.abs(d) >= 100) findings.push({ level: "problem", title: d > 0 ? `You would pay ${fmt(d)} more than the stated total` : `The stated total is ${fmt(-d)} more than the payments listed`,
      detail: `The contract states ${fmt(cents(total.amount))}. Its own payments add up to ${fmt(computed)}.`, quote: total.quote });
    else findings.push({ level: "info", title: "The stated total matches the payments", detail: `Both come to ${fmt(computed)}.`, quote: total.quote });
  }
  if (credit !== null && charge && Math.abs(credit - cents(charge.amount)) >= 100)
    findings.push({ level: "problem", title: "The stated finance charge does not match", detail: `The contract states ${fmt(cents(charge.amount))}. The real cost above the cash price is ${fmt(credit)}.`, quote: charge.quote });
  if (!cash) findings.push({ level: "problem", title: "No cash price found", detail: raw.asset_type === "other" ? "Ask the lender for it in writing. Without it you cannot see what paying in instalments costs." : "For motor vehicles, section 2 of the Hire-Purchase Act says the owner must state the cash price in writing before the agreement is made. Ask the lender for it." });
  if (!total) findings.push({ level: "check", title: "No total price found", detail: computed === null ? "Ask the lender for the full hire-purchase price." : `By our calculation it is ${fmt(computed)}. Ask the lender to confirm it in writing.` });
  if (!inst || !count) findings.push({ level: "check", title: "The payment schedule is unclear", detail: "We could not find both the instalment amount and how many there are, so the true cost cannot be calculated." });
  for (const f of fees.filter((x) => !x.mandatory)) findings.push({ level: "check", title: `Possible extra charge: ${f.label}`, detail: `${fmt(cents(f.amount))}. Not included in the total above.`, quote: f.quote });
  for (const c of clauses.filter((x) => x.concern !== "none")) findings.push({ level: c.concern === "serious" ? "problem" : "check", title: ({ repossession: "Repossession", deposit_forfeiture: "Losing your deposit", statement_refusal: "Statement of payments", termination: "Ending the agreement", price_change: "Price can change", rights_waiver: "Giving up rights", late_penalty: "Late payment penalty", ownership_transfer: "Receiving ownership", remote_lock: "Remote locking", other: "Clause to check" })[c.topic], detail: c.why, quote: c.quote });

  const corrections: { current: string; proposed: string; why: string }[] = [];
  if (computed !== null && total && Math.abs(computed - cents(total.amount)) >= 100) corrections.push({ current: total.quote, why: "The total must equal the payments the contract itself lists.",
    proposed: `The total hire-purchase price is ${fmt(computed)}, made up of: ${steps.map((s) => `${s.label} = ${fmt(cents(s.amount))}`).join("; ")}. No other mandatory charge is payable.` });
  if (credit !== null && charge && Math.abs(credit - cents(charge.amount)) >= 100) corrections.push({ current: charge.quote, why: "The charge is the total payable minus the cash price.", proposed: `The total finance charge, including all mandatory fees, is ${fmt(credit)}.` });

  const days = count && freq ? count.count * FREQ_DAYS[freq.value] : null;
  return {
    currency: raw.currency, asset_type: raw.asset_type,
    figures: { cash_price: cash, deposit, instalment_amount: inst, instalment_count: count, frequency: freq, stated_total: total, stated_finance_charge: charge, fees },
    computed: computed === null ? null : { steps, total: computed / 100, cost_above_cash_price: credit === null ? null : credit / 100,
      times_cash_price: cash && cash.amount > 0 ? Math.round((computed / cents(cash.amount)) * 100) / 100 : null, approx_days: days,
      difference_from_stated_total: total ? (computed - cents(total.amount)) / 100 : null },
    protected_threshold: raw.asset_type === "motor_vehicle" ? "3/5" : raw.asset_type === "other" ? "1/2" : null,
    findings, corrections, unverified: dropped,
  };
}
export type ContractAudit = ReturnType<typeof auditExtraction>;
