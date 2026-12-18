// Simulated bike controller (build spec §6.5, revised by the security review). It stores the lender's CKB key at
// pairing and accepts only lender-signed credentials: access credentials (from the reconciled ownership ledger) and
// day passes (cooling-off holds, grace). Receipts are proofs of payment for the verifier, not device keys.
export interface BikeState {
  agreementId: string; x0: string; n: number; unitsPerDay: number;
  /** Lender's CKB key (signs day passes); from the agreement. */
  lenderPubkey: string;
  /** Lender-signed day pass currently in force (unlocks without payment until passUntil). */
  passUntil?: number; passIds?: string[];
  xLast: string; jLast: number; paidUntil: number /* ms epoch */; graceHours: number; updatedAt: number;
  /** Last accepted access credential seq; permanent = a signed completion authorisation was accepted. */
  credSeq?: number; permanent?: boolean;
  /** Simulated motion sensor. The controller never locks a moving bike (C15): the lock waits until it stops. */
  moving?: boolean;
}
const KEY = (id: string) => `titlo:bike:${id.toLowerCase()}`;
const DAY = 86_400_000;

export function loadBike(id: string): BikeState | null {
  const s = localStorage.getItem(KEY(id));
  return s ? JSON.parse(s) : null;
}
export function initBike(a: { id: string; x0: string; n: number; lenderPubkey: string }): BikeState {
  const existing = loadBike(a.id);
  if (existing && existing.x0 === a.x0) {
    if (existing.lenderPubkey !== a.lenderPubkey) { existing.lenderPubkey = a.lenderPubkey; localStorage.setItem(KEY(a.id), JSON.stringify(existing)); }
    return existing;
  }
  const s: BikeState = { agreementId: a.id, x0: a.x0, n: a.n, unitsPerDay: 1, lenderPubkey: a.lenderPubkey, xLast: a.x0, jLast: 0, paidUntil: 0, graceHours: 24, updatedAt: Date.now() };
  localStorage.setItem(KEY(a.id), JSON.stringify(s));
  return s;
}

export type Verdict = { ok: true; state: BikeState } | { ok: false; reason: string };

/**
 * Accept a lender-signed access credential (security review pt 2/3). The controller never unlocks from a raw receipt:
 * the lender issues credentials only from the reconciled ledger after verified settlement, so a refunded or unpaid
 * payment can never leave the device unlocked. Checked here: lender signature (key stored at pairing), agreement,
 * strictly increasing seq (no replay of an older, more generous credential).
 */
export async function applyCredential(id: string, cred: import("@titlo/ckb").SignedAccessCredential): Promise<Verdict> {
  const s = loadBike(id);
  if (!s) return { ok: false, reason: "controller not initialised" };
  const { verifyCredential } = await import("@titlo/ckb");
  const v = await verifyCredential(cred, s.lenderPubkey, s.agreementId);
  if (!v.ok) return { ok: false, reason: v.reason ?? "invalid" };
  if (cred.seq <= (s.credSeq ?? 0)) return { ok: false, reason: `stale credential (seq ${cred.seq} ≤ ${s.credSeq ?? 0})` };
  const next: BikeState = { ...s, credSeq: cred.seq, jLast: cred.units_credited, paidUntil: cred.access_until, updatedAt: Date.now() };
  localStorage.setItem(KEY(id), JSON.stringify(next));
  bc()?.postMessage({ type: "bike", id: id.toLowerCase() });
  return { ok: true, state: next };
}

/** Unlock for good: only on the lender's signed completion authorisation, never because a receipt or credential reached N (C31). */
export async function applyCompletion(id: string, c: import("@titlo/ckb").SignedCompletion): Promise<{ ok: boolean; reason?: string }> {
  const s = loadBike(id);
  if (!s) return { ok: false, reason: "controller not initialised" };
  if (s.permanent) return { ok: true };
  const { verifyCompletion } = await import("@titlo/ckb");
  const v = await verifyCompletion(c, s.lenderPubkey, s.agreementId);
  if (!v.ok) return v;
  if (c.n !== s.n) return { ok: false, reason: "it is for a different number of days" };
  localStorage.setItem(KEY(id), JSON.stringify({ ...s, permanent: true, updatedAt: Date.now() }));
  bc()?.postMessage({ type: "bike", id: id.toLowerCase() });
  return { ok: true };
}

/** Accept a lender-signed day pass (verified against the lender key the controller stores). */
export async function applyDayPass(id: string, pass: import("@titlo/ckb").SignedDayPass): Promise<{ ok: boolean; reason?: string }> {
  const s = loadBike(id);
  if (!s) return { ok: false, reason: "controller not initialised" };
  const { verifyDayPass } = await import("@titlo/ckb");
  const v = await verifyDayPass(pass, s.lenderPubkey, s.agreementId);
  if (!v.ok) return v;
  if (s.passIds?.includes(pass.pass_id)) return { ok: false, reason: "pass already used" };
  if (pass.valid_until <= Date.now()) return { ok: false, reason: "pass expired" };
  const next: BikeState = { ...s, passUntil: Math.max(s.passUntil ?? 0, pass.valid_until), passIds: [...(s.passIds ?? []), pass.pass_id], updatedAt: Date.now() };
  localStorage.setItem(KEY(id), JSON.stringify(next));
  bc()?.postMessage({ type: "bike", id: id.toLowerCase() });
  return { ok: true };
}

export type BikeMode = "unlocked-forever" | "unlocked" | "day-pass" | "grace" | "lock-when-stopped" | "locked";
export function bikeMode(s: BikeState, now = Date.now()): BikeMode {
  if (s.permanent) return "unlocked-forever";
  if (now < s.paidUntil) return "unlocked";
  if (s.passUntil && now < s.passUntil) return "day-pass";
  if (s.paidUntil > 0 && now < s.paidUntil + s.graceHours * 3_600_000) return "grace";
  return s.moving ? "lock-when-stopped" : "locked";
}
/** A locked bike cannot start moving; a moving bike can always stop. */
export function setMoving(id: string, moving: boolean) {
  const s = loadBike(id);
  if (!s || (moving && bikeMode(s) === "locked")) return s;
  const next = { ...s, moving, updatedAt: Date.now() };
  localStorage.setItem(KEY(id), JSON.stringify(next));
  bc()?.postMessage({ type: "bike", id: id.toLowerCase() });
  return next;
}

let chan: BroadcastChannel | null = null;
export function bc(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  chan ??= new BroadcastChannel("titlo-sim");
  return chan;
}
