import { ApiError } from "./errors.js";

/**
 * Limits for the public "Try the demo" button (Maris approved it as an exception to the feature freeze, 2026-12-18).
 * Anyone can call it, and every accepted demo costs the lender wallet testnet CKB, so creation is capped three ways.
 */
export interface DemoLimits {
  /** Demo agreements per UTC day, all visitors. */ perDay: number;
  /** Demo agreements per UTC day from one network address. */ perAddress: number;
  /** The lender wallet must keep this much CKB (shannons) after reserving for open demos. */ walletFloor: bigint;
  /** CKB (shannons) set aside for each demo that may still be accepted and funded. */ reserve: bigint;
}
export const DEMO_TTL_MS = 24 * 3_600_000;
export const DEMO_HOLD_MS = 2 * 3_600_000;
export const DEMO_TENDERS_MAX = 2;
export interface DemoUse { createdAt: string; accepted: boolean; funded: boolean }

const CKB = 100_000_000n;
export function demoLimitsFromEnv(env: Record<string, string | undefined>): DemoLimits {
  return {
    perDay: Number(env.DEMO_PER_DAY ?? 20), perAddress: Number(env.DEMO_PER_ADDRESS ?? 5),
    walletFloor: BigInt(env.DEMO_WALLET_FLOOR_CKB ?? 10_000) * CKB, reserve: BigInt(env.DEMO_RESERVE_CKB ?? 6_000) * CKB,
  };
}

/** Last X-Forwarded-For entry is the one our own proxy added; earlier ones are client-supplied. IPv6 counts per /64. */
export function clientAddress(xff: string | string[] | undefined, socket: string): string {
  const last = (Array.isArray(xff) ? xff.join(",") : xff ?? "").split(",").pop()!.trim() || socket;
  if (!last.includes(":") || last.includes(".")) return last;
  const [head = "", tail] = last.split("::");
  const h = head.split(":").filter(Boolean), t = (tail ?? "").split(":").filter(Boolean);
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return full.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":") + "::/64";
}

/** A demo not accepted within 24 h can no longer be used, so it stops reserving CKB. */
export const demoExpired = (createdAt: string, accepted: boolean, now = Date.now()) => !accepted && now - Date.parse(createdAt) > DEMO_TTL_MS;

/** Throws limit_exceeded when a new demo may not be created. */
export function checkDemoLimits(l: DemoLimits, demos: readonly DemoUse[], fromAddress: number, balance: bigint, now = Date.now()): void {
  const day = new Date(now).toISOString().slice(0, 10);
  if (demos.filter((d) => d.createdAt.startsWith(day)).length >= l.perDay)
    throw new ApiError("limit_exceeded", "today's demo agreements are all taken; new ones open at 00:00 UTC", { per_day: l.perDay });
  if (fromAddress >= l.perAddress)
    throw new ApiError("limit_exceeded", "your network has used its demo agreements for today; continue one you already opened", { per_address: l.perAddress });
  // Once accepted, the agreement, title and deposit cells are already paid for: only node funding and later records remain.
  // After two quiet hours a demo no longer holds money back: abandoned ones would otherwise shut new visitors out.
  const fresh = (d: DemoUse) => now - Date.parse(d.createdAt) < DEMO_HOLD_MS;
  const open = demos.reduce((s, d) => s + (d.funded || !fresh(d) ? 0n : d.accepted ? l.reserve / 2n : l.reserve), 0n);
  if (balance - open - l.reserve < l.walletFloor)
    throw new ApiError("limit_exceeded", "the demo is paused: the testnet wallet needs a top-up");
}

/** Runs tasks for the same key one after another (check-then-act steps must not interleave). */
export class KeyedLock {
  private tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const p = (this.tails.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = p.catch(() => undefined).then(() => { if (this.tails.get(key) === tail) this.tails.delete(key); });
    this.tails.set(key, tail);
    return p;
  }
}
