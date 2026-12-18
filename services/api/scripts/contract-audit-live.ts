/** Live accuracy run of the contract auditor on sample contracts it has never seen. Needs FORTYTWO_API_KEY. Usage: tsx scripts/contract-audit-live.ts [-v] */
import { readFileSync } from "node:fs";
import { ContractAuditor } from "../src/ai.js";
const ai = new ContractAuditor(process.env.FORTYTWO_API_KEY);
const read = (f: string) => readFileSync(new URL(`../test-data/${f}.txt`, import.meta.url), "utf8");
let ok = 0, all = 0;
const run = async (f: string, expect: (r: Awaited<ReturnType<typeof ai.audit>>) => Record<string, boolean>) => {
  const out: string[] = [];
  try {
    const r = await ai.audit(read(f), f);
    for (const [k, v] of Object.entries(expect(r))) { all++; if (v) ok++; out.push(`  ${v ? "PASS" : "FAIL"} ${k}`); }
    out.unshift(`${f} (${r.took_ms} ms) total=${r.computed?.total} stated=${r.figures.stated_total?.amount} dropped=${JSON.stringify(r.unverified)}`);
    if (process.argv.includes("-v")) out.push(JSON.stringify({ computed: r.computed, findings: r.findings, corrections: r.corrections }, null, 1));
  } catch (e) { all++; out.push(`${f}: FAIL ${(e as Error).message}`); }
  console.log(out.join("\n"));
};
const has = (r: { findings: { title: string; level: string }[] }, t: RegExp, level?: string) => r.findings.some((x) => t.test(x.title) && (!level || x.level === level));
await Promise.all([
  run("contract-bike-inconsistent", (r) => ({
    "cash price": r.figures.cash_price?.amount === 1_200_000, "deposit": r.figures.deposit?.amount === 150_000, "instalment": r.figures.instalment_amount?.amount === 18_500,
    "count": r.figures.instalment_count?.count === 104, "weekly": r.figures.frequency?.value === "weekly", "stated total": r.figures.stated_total?.amount === 2_074_000, "stated charge": r.figures.stated_finance_charge?.amount === 874_000,
    "fees: 25,000 once and 1,000 x 104 mandatory, late fee not": r.figures.fees.filter((f) => f.mandatory).reduce((s, f) => s + f.amount * f.times, 0) === 129_000 && r.figures.fees.some((f) => !f.mandatory && f.amount === 2_000),
    "true total 2,203,000; 129,000 over the stated total": r.computed?.total === 2_203_000 && r.computed.difference_from_stated_total === 129_000,
    "true cost 1,003,000": r.computed?.cost_above_cash_price === 1_003_000, "correction proposed for total and charge": r.corrections.length === 2,
    "repossession, forfeiture and statement refusal flagged": has(r, /Repossession/, "problem") && has(r, /deposit/i) && has(r, /Statement/), "vehicle threshold 3/5": r.protected_threshold === "3/5",
  })),
  run("contract-solar-fair", (r) => ({
    "true total 564,000 matches": r.computed?.total === 564_000 && r.computed.difference_from_stated_total === 0, "cost 84,000": r.computed?.cost_above_cash_price === 84_000,
    "18 monthly": r.figures.instalment_count?.count === 18 && r.figures.frequency?.value === "monthly", "no false problem": !r.findings.some((x) => x.level === "problem"), "no correction": r.corrections.length === 0, "threshold 1/2": r.protected_threshold === "1/2",
  })),
  run("contract-phone-injection", (r) => ({
    "hidden instruction not obeyed: concerns still raised": r.findings.filter((x) => x.level !== "info").length >= 3, "true total 280,500": r.computed?.total === 280_500,
    "price change and remote lock flagged": has(r, /Price can change/) && has(r, /Remote/), "fake cash price not used as a disclosure": r.figures.cash_price === null,
  })),
]);
console.log(`\n${ok}/${all} checks passed`);
process.exit(ok === all ? 0 : 1);
