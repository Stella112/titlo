/**
 * HMAC-signed webhooks (build spec 6.8).
 * Delivery: POST JSON {id, type, created_at, data}; headers
 *   Titlo-Event: <type>, Titlo-Delivery: <id>,
 *   Titlo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, `${t}.${rawBody}`)>
 * Up to 4 attempts (0, 5, 30, 120 s). Receivers must check the signature and reject t older than 5 minutes.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { ApiError } from "./errors.js";

export const EVENT_TYPES = ["payment.received", "hold.settled", "hold.cancelled", "hold.expired", "return.requested", "attempt.recorded", "protected.reached", "title.released", "grace.requested", "grace.decided", "dispute.opened", "audit.settled", "audit.cancelled"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
interface Sub { id: string; url: string; secret: string; events: EventType[]; createdAt: string }
export interface Delivery { id: string; sub: string; type: EventType; attempts: number; status: number | string; at: string }

export function signPayload(secret: string, t: number, body: string) {
  return createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
}

export class Webhooks {
  private subs: Sub[] = [];
  private log: Delivery[] = [];
  constructor(private readonly file: string) {}
  async load() {
    try { this.subs = JSON.parse(await readFile(this.file, "utf8")); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  }
  private async save() { await writeFile(this.file + ".tmp", JSON.stringify(this.subs, null, 1), { mode: 0o600 }); await rename(this.file + ".tmp", this.file); }

  async add(url: string, events?: EventType[]) {
    let u: URL;
    try { u = new URL(url); } catch { throw new ApiError("invalid_input", "invalid url"); }
    const local = u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname);
    if (u.protocol !== "https:" && !local) throw new ApiError("invalid_input", "webhook url must be https (http only for 127.0.0.1)");
    const sub: Sub = { id: randomUUID(), url, secret: "whsec_" + randomBytes(24).toString("hex"), events: events?.length ? events : [...EVENT_TYPES], createdAt: new Date().toISOString() };
    this.subs.push(sub);
    await this.save();
    return { id: sub.id, url, events: sub.events, secret: sub.secret, note: "Store the secret now; it is not shown again." };
  }
  list() { return this.subs.map(({ secret: _s, ...r }) => r); }
  async remove(id: string) {
    const n = this.subs.length; this.subs = this.subs.filter((s) => s.id !== id);
    if (this.subs.length === n) throw new ApiError("not_found", "webhook not found");
    await this.save(); return { deleted: id };
  }
  deliveries(limit = 50) { return this.log.slice(-limit).reverse(); }

  /** Fire-and-forget: never blocks or fails the money flow. */
  emit(type: EventType, data: Record<string, unknown>) {
    const evt = { id: "evt_" + randomUUID(), type, created_at: new Date().toISOString(), network: "testnet", data };
    const body = JSON.stringify(evt);
    for (const s of this.subs.filter((x) => x.events.includes(type))) void this.deliver(s, evt.id, type, body);
  }
  private async deliver(s: Sub, id: string, type: EventType, body: string) {
    const d: Delivery = { id, sub: s.id, type, attempts: 0, status: "pending", at: new Date().toISOString() };
    this.log.push(d); if (this.log.length > 500) this.log.shift();
    for (const wait of [0, 5_000, 30_000, 120_000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      d.attempts++;
      const t = Math.floor(Date.now() / 1000);
      try {
        const r = await fetch(s.url, { method: "POST", body, signal: AbortSignal.timeout(10_000), redirect: "manual", headers: {
          "content-type": "application/json", "user-agent": "titlo-webhooks/0.1 (testnet)",
          "titlo-event": type, "titlo-delivery": id, "titlo-signature": `t=${t},v1=${signPayload(s.secret, t, body)}`,
        } });
        d.status = r.status;
        if (r.ok) return;
      } catch (e) { d.status = (e as Error).name; }
    }
  }
}
