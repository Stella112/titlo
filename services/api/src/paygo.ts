import { createHash } from "node:crypto";
import openpaygo from "openpaygo";

/**
 * Solar configuration of the engine: OpenPAYGO Token codes (npm openpaygo 0.0.8, EnAccess) issued after each Fiber
 * payment, plus a simulated device that accepts them. The payment receipt is still the proof of payment; a code only
 * carries activation days. The device key is derived from the agreement seed and never leaves the server: a real device
 * would hold it in hardware, and anyone who has it can make codes.
 */
export interface PaygoCode { key: string; code: string; kind: "add_days" | "lock" | "unlock_forever"; days: number; at: string }
export interface PaygoState {
  /** Server-side token counter. */ count: number;
  codes: PaygoCode[];
  device: { count: number; used: number[]; until: number; permanent: boolean; fails: number; blockedUntil: number };
}
export const newPaygo = (): PaygoState => ({ count: 0, codes: [], device: { count: 0, used: [0], until: 0, permanent: false, fails: 0, blockedUntil: 0 } });
const DAY = 86_400_000;
const T = openpaygo.TokenTypes;
export const paygoKey = (seed: string, agreementId: string) =>
  createHash("sha256").update("TITLO/openpaygo/key/v1").update(Buffer.from(seed.slice(2), "hex")).update(Buffer.from(agreementId.slice(2), "hex")).digest("hex").slice(0, 32);

export function issueCode(s: PaygoState, secretKeyHex: string, e: { key: string; kind: PaygoCode["kind"]; days?: number; at: string }): void {
  if (s.codes.some((c) => c.key === e.key)) return;
  const enc = new openpaygo.Encoder();
  // One code carries at most 995 days (the library's MAX_ACTIVATION_VALUE); longer payments are split.
  const parts = e.kind === "add_days" ? Array.from({ length: Math.ceil(e.days! / 995) }, (_, i) => Math.min(995, e.days! - i * 995)) : [0];
  parts.forEach((days, i) => {
    const r = enc.generateToken(e.kind === "unlock_forever" ? { secretKeyHex, count: s.count, tokenType: T.DISABLE_PAYG }
      : { secretKeyHex, count: s.count, tokenType: e.kind === "lock" ? T.SET_TIME : T.ADD_TIME, value: days });
    s.count = r.newCount;
    s.codes.push({ key: i ? `${e.key}#${i}` : e.key, code: r.finalToken, kind: e.kind, days, at: e.at });
  });
}

/** The simulated device's keypad. Five wrong codes block it for a minute. */
export function enterCode(s: PaygoState, secretKeyHex: string, code: string, now = Date.now()): { ok: boolean; message: string } {
  const d = s.device;
  if (now < d.blockedUntil) return { ok: false, message: "Too many wrong codes. Wait a minute." };
  const fail = (message: string) => { if (++d.fails >= 5) { d.fails = 0; d.blockedUntil = now + 60_000; } return { ok: false, message }; };
  if (!/^\d{9}$/.test(code)) return fail("A code has 9 digits");
  const r = new openpaygo.Decoder().decodeToken({ token: code, secretKeyHex, count: d.count, usedCounts: d.used });
  if (r.tokenType === T.ALREADY_USED) return fail("Code already used");
  if (r.tokenType === T.INVALID || r.count === undefined) return fail("Wrong code");
  d.fails = 0;
  d.count = Math.max(d.count, r.count); // an older unused code must not lower the counter
  d.used = r.updatedCounts ?? d.used;
  if (r.tokenType === T.DISABLE_PAYG) { d.permanent = true; return { ok: true, message: "Unlocked for good" }; }
  if (r.tokenType === T.SET_TIME) { d.until = now + (r.value ?? 0) * DAY; d.permanent = false; return { ok: true, message: r.value ? `Set to ${r.value} days` : "Device locked" }; }
  if (r.tokenType === T.ADD_TIME) { d.until = Math.max(now, d.until) + (r.value ?? 0) * DAY; return { ok: true, message: `Added ${r.value} day(s)` }; }
  return { ok: true, message: "Counter updated" };
}
