/**
 * Lender keys, per-key caps and the audit log (build spec 6.8: "Lender money tools enforce per-key caps and
 * write an audit record"). Applies to REST and MCP alike (MCP forwards the caller's key).
 */
import { appendFile, readFile } from "node:fs/promises";
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "./errors.js";

export type MoneyAction = "hold.settle" | "hold.cancel" | "rebate.send";
export interface Caps {
  /** Max shannons per rebate call. */ rebatePerCall: bigint;
  /** Max shannons of rebates per UTC day. */ rebatePerDay: bigint;
  /** Max settle + cancel actions per UTC day. */ holdActionsPerDay: number;
}
export interface LenderKey { id: string; token: string; caps: Caps;
  /** Demo visitor's key: works for this one agreement only. */ only?: string }
export interface AuditRec { at: string; key: string; action: MoneyAction; agreement_id: string; amount: string; ok: boolean; result?: unknown; error?: string }

const sameToken = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest(), y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

export class Audit {
  private recs: AuditRec[] = [];
  constructor(private readonly file: string, readonly keys: LenderKey[]) {}

  async load() {
    try { this.recs = (await readFile(this.file, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRec); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  }
  keyFor(token: string): LenderKey | undefined { return token ? this.keys.find((k) => sameToken(k.token, token)) : undefined; }

  private today(key: string, action: MoneyAction | MoneyAction[]) {
    const day = new Date().toISOString().slice(0, 10);
    const acts = Array.isArray(action) ? action : [action];
    return this.recs.filter((r) => r.ok && r.key === key && acts.includes(r.action) && r.at.startsWith(day));
  }
  usage(key: LenderKey) {
    const reb = this.today(key.id, "rebate.send").reduce((s, r) => s + BigInt(r.amount), 0n);
    return { key: key.id, day: new Date().toISOString().slice(0, 10),
      rebate_sent_today: reb.toString(), rebate_per_day: key.caps.rebatePerDay.toString(), rebate_per_call: key.caps.rebatePerCall.toString(),
      hold_actions_today: this.today(key.id, ["hold.settle", "hold.cancel"]).length, hold_actions_per_day: key.caps.holdActionsPerDay };
  }

  /** Check caps, run the action, and append an audit record whatever the outcome (refusals included). */
  async run<T>(key: LenderKey, action: MoneyAction, agreementId: string, amount: bigint, fn: () => Promise<T>): Promise<T> {
    const rec: AuditRec = { at: new Date().toISOString(), key: key.id, action, agreement_id: agreementId, amount: amount.toString(), ok: false };
    try {
      if (action === "rebate.send") {
        if (amount > key.caps.rebatePerCall) throw new ApiError("limit_exceeded", `rebate above this key's per-call cap`, this.usage(key));
        const used = this.today(key.id, "rebate.send").reduce((s, r) => s + BigInt(r.amount), 0n);
        if (used + amount > key.caps.rebatePerDay) throw new ApiError("limit_exceeded", `rebate above this key's daily cap`, this.usage(key));
      } else if (this.today(key.id, ["hold.settle", "hold.cancel"]).length >= key.caps.holdActionsPerDay) {
        throw new ApiError("limit_exceeded", "daily settle/cancel cap reached for this key", this.usage(key));
      }
      const out = await fn();
      rec.ok = true; rec.result = out;
      return out;
    } catch (e) {
      rec.error = e instanceof ApiError ? `${e.code}: ${e.message}` : (e as Error).message;
      throw e;
    } finally {
      this.recs.push(rec);
      await appendFile(this.file, JSON.stringify(rec) + "\n", { mode: 0o600 });
    }
  }
  /** Hash chain over the whole log: changing or removing any entry changes the head. */
  head() {
    let h = "00".repeat(32);
    for (const r of this.recs) h = createHash("sha256").update(h).update(JSON.stringify(r)).digest("hex");
    return { entries: this.recs.length, head: `0x${h}` };
  }
  list(limit = 100) { return this.recs.slice(-limit).reverse(); }
}
