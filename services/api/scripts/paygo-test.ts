/** Offline: OpenPAYGO codes against the library's own published vector, then the simulated device. */
import { createRequire } from "node:module";
import openpaygo from "openpaygo";
import { enterCode, issueCode, newPaygo, paygoKey } from "../src/paygo.js";
let bad = 0; const check = (n: string, ok: boolean, x: unknown = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${n}`, x); if (!ok) bad++; };
// The package ships the official sample_tokens.json: every 9-digit vector must be reproduced and decoded exactly.
type V = { token: string; token_type: "ADD_TIME" | "SET_TIME" | "DISABLE_PAYG" | "COUNTER_SYNC" | "INVALID"; key: string; count: number; new_count: number; starting_code: number; restricted_digit_set: boolean; extended_token: boolean; value_raw: number | null };
const vec = (createRequire(import.meta.url)("openpaygo/test/sample_tokens.json") as V[]).filter((x) => !x.extended_token && !x.restricted_digit_set && ["ADD_TIME", "SET_TIME", "DISABLE_PAYG"].includes(x.token_type) && (x.value_raw ?? 0) <= 995);
let same = 0;
for (const x of vec) {
  const base = { secretKeyHex: x.key, count: x.count, startingCode: x.starting_code };
  const g = new openpaygo.Encoder().generateToken({ ...base, tokenType: openpaygo.TokenTypes[x.token_type], ...(x.token_type === "DISABLE_PAYG" ? {} : { value: x.value_raw! }) } as never);
  const d = new openpaygo.Decoder().decodeToken({ token: x.token, ...base, usedCounts: [x.count] } as never);
  if (g.finalToken === x.token && g.newCount === x.new_count && d.tokenType === openpaygo.TokenTypes[x.token_type] && d.count === x.new_count) same++;
}
check("official OpenPAYGO sample vectors reproduced and decoded", vec.length > 0 && same === vec.length, `${same}/${vec.length}`);
const k = paygoKey("0x" + "11".repeat(32), "0x" + "22".repeat(32)), k2 = paygoKey("0x" + "11".repeat(32), "0x" + "23".repeat(32));
const s = newPaygo(), at = "2026-12-18T00:00:00Z", t0 = 1_000_000, D = 86_400_000;
issueCode(s, k, { key: "a", kind: "add_days", days: 1, at }); issueCode(s, k, { key: "a", kind: "add_days", days: 1, at }); issueCode(s, k, { key: "b", kind: "add_days", days: 3, at });
check("one code per payment", s.codes.length === 2 && s.codes.every((c) => /^\d{9}$/.test(c.code)));
check("a 3-day code entered first adds 3 days", enterCode(s, k, s.codes[1]!.code, t0).ok && s.device.until === t0 + 3 * D);
check("the earlier unused code still works once", enterCode(s, k, s.codes[0]!.code, t0).ok && s.device.until === t0 + 4 * D);
check("replays refused", !enterCode(s, k, s.codes[0]!.code, t0).ok && !enterCode(s, k, s.codes[1]!.code, t0).ok && s.device.until === t0 + 4 * D);
const o = newPaygo(); issueCode(o, k2, { key: "x", kind: "add_days", days: 7, at });
check("another device's code refused", !enterCode(s, k, o.codes[0]!.code, t0).ok);
issueCode(s, k, { key: "return", kind: "lock", at }); check("lock code on return", enterCode(s, k, s.codes[2]!.code, t0).ok && s.device.until === t0);
issueCode(s, k, { key: "done", kind: "unlock_forever", at }); check("final code unlocks for good", enterCode(s, k, s.codes[3]!.code, t0).ok && s.device.permanent);
for (let i = 0; i < 5; i++) enterCode(s, k, "000000000", t0);
check("keypad blocks after 5 wrong codes, then recovers", /Wait/.test(enterCode(s, k, "123", t0).message) && !/Wait/.test(enterCode(s, k, "123", t0 + 61_000).message));
process.exit(bad ? 1 : 0);
