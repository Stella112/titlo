/** Offline: documents claim the Hire-Purchase Act only for motor vehicles (section 1), and name the exceptions. */
import { buildPack, LANGUAGES, NOT_COVERED, type PackFacts } from "../src/rights.js";
let fail = 0; const check = (l: string, ok: boolean) => { if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", l); };
const f = (motor: boolean, prot = true): PackFacts => ({ motor, id: "0x1", asset: motor ? "Motorbike" : "Solar kit", hp: "800", cash: "700", deposit: "100", paid: "600", instalments: "500", refunded: "0", remaining: "200", pct: "75", threshold: motor ? "3/5" : "1/2", thresholdAmount: "480", shortfall: "0", protected: prot, attempts: [], due: { count: 0, total: "0" }, future: { count: 2, total: "200" }, unitsPaid: 5, n: 7, agreementTx: null, protectedTx: null, receipts: [], logHead: null, logCount: 0, at: "2026-12-18T00:00:00Z" });
for (const l of LANGUAGES) {
  const doc = (m: boolean) => buildPack(f(m), l), letter = (m: boolean) => doc(m)[0]!.text;
  check(`${l}: the letter cites the Act for a motorbike, not for a solar kit`, /Hire-Purchase/.test(letter(true)) && !/Hire-Purchase/.test(letter(false)) && !/undefined|\$\{/.test(letter(true) + letter(false)));
}
const bike = buildPack(f(true), "en"), solar = buildPack(f(false), "en"), by = (p: typeof bike, id: string) => p.find((d) => d.id === id)!.text;
check("request: 20 kobo and 14 days for a vehicle", /20 kobo/.test(by(bike, "s6_request")) && /Within 14 days/.test(by(bike, "s6_request")));
check("request: solar says the Act probably does not apply", by(solar, "s6_request").includes(NOT_COVERED) && !/kobo/.test(by(solar, "s6_request")));
check("status: vehicle names the storage exception", /9\(5\)/.test(by(bike, "s9_status")) && /9\(3\)/.test(by(bike, "s9_status")));
check("status: solar promises no court order and no refund", !/must go to court|claim back everything/.test(by(solar, "s9_status")) && by(solar, "s9_status").includes(NOT_COVERED));
check("not protected yet: no refund claimed", /does not apply yet/.test(buildPack(f(true, false), "en").find((d) => d.id === "s9_status")!.text));
console.log(fail ? "LEGAL TEXT: FAIL" : "LEGAL TEXT: PASS"); process.exit(fail ? 1 : 0);
