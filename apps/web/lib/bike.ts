// Simulated bike controller (CLAUDE.md §6.5). It never trusts the server: it stores (x_last, j_last) and
// accepts a new link x_j only if hashing it (j - j_last) times gives x_last (max 2000 hashes).
export interface BikeState {
  agreementId: string; x0: string; n: number; unitsPerDay: number;
  /** Lender's CKB key (signs day passes); from the agreement. */
  lenderPubkey: string;
  /** Lender-signed day pass currently in force (unlocks without payment until passUntil). */
  passUntil?: number; passIds?: string[];
  xLast: string; jLast: number; paidUntil: number /* ms epoch */; graceHours: number; updatedAt: number;
}
const KEY = (id: string) => `titlo:bike:${id.toLowerCase()}`;
const DAY = 86_400_000;

async function sha(hexIn: string): Promise<string> {
  const b = Uint8Array.from(hexIn.slice(2).match(/../g)!.map((x) => parseInt(x, 16)));
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  return "0x" + Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
}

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

export type Verdict = { ok: true; state: BikeState; hashes: number } | { ok: false; reason: string };

export async function submitLink(id: string, link: string, j: number): Promise<Verdict> {
  const s = loadBike(id);
  if (!s) return { ok: false, reason: "controller not initialised" };
  if (!/^0x[0-9a-f]{64}$/i.test(link)) return { ok: false, reason: "malformed link" };
  if (j <= s.jLast) return { ok: false, reason: `stale link (j=${j} ≤ last ${s.jLast})` };
  if (j > s.n) return { ok: false, reason: `j=${j} beyond N=${s.n}` };
  const steps = j - s.jLast;
  if (steps > 2000) return { ok: false, reason: "more than 2000 hashes" };
  let x = link.toLowerCase();
  for (let i = 0; i < steps; i++) x = await sha(x);
  if (x !== s.xLast.toLowerCase()) return { ok: false, reason: "link does not hash to the stored x_last — rejected" };
  const days = steps / s.unitsPerDay;
  const base = Math.max(Date.now(), s.paidUntil);
  const next: BikeState = { ...s, xLast: link.toLowerCase(), jLast: j, paidUntil: base + days * DAY, updatedAt: Date.now() };
  localStorage.setItem(KEY(id), JSON.stringify(next));
  bc()?.postMessage({ type: "bike", id: id.toLowerCase() });
  return { ok: true, state: next, hashes: steps };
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

export type BikeMode = "unlocked-forever" | "unlocked" | "day-pass" | "grace" | "locked";
export function bikeMode(s: BikeState, now = Date.now()): BikeMode {
  if (s.jLast >= s.n) return "unlocked-forever";
  if (now < s.paidUntil) return "unlocked";
  if (s.passUntil && now < s.passUntil) return "day-pass";
  if (s.paidUntil > 0 && now < s.paidUntil + s.graceHours * 3_600_000) return "grace";
  return "locked";
}

let chan: BroadcastChannel | null = null;
export function bc(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  chan ??= new BroadcastChannel("titlo-sim");
  return chan;
}
