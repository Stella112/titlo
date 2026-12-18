// Same-origin REST client for services/api (proxied by Caddy at /api/v1).
export const API = "/api/v1";
export const CKB = 100_000_000n;
export const EXPLORER_TX = "https://testnet.explorer.nervos.org/transaction/";

export class ApiErr extends Error {
  constructor(public code: string, message: string, public details?: unknown) { super(message); }
}

export async function api<T = any>(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(API + path, {
    method,
    headers: { ...(opts.body ? { "content-type": "application/json" } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiErr(j?.error?.code ?? "http_" + r.status, j?.error?.message ?? r.statusText, j?.error?.details);
  return j as T;
}

/** Shannons -> "1,234.5 CKB" */
export function ckb(shannons: string | bigint | number): string {
  const v = BigInt(shannons);
  const whole = v / CKB, frac = v % CKB;
  const f = frac === 0n ? "" : "." + frac.toString().padStart(8, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${f} CKB`;
}

/** tNGN base units (100 = 1 tNGN) -> "1,234.50 tNGN (testnet)" */
export function tngn(units: string | bigint | number): string {
  const v = BigInt(units);
  return `${(v / 100n).toLocaleString("en-US")}.${(v % 100n).toString().padStart(2, "0")} tNGN (testnet)`;
}

/** Agreement amount in its own currency (CKB shannons unless the agreement is priced in tNGN). */
export function money(v: string | bigint | number, currency?: string | null): string {
  return currency === "tNGN" ? tngn(v) : ckb(v);
}

export function saveBuyerToken(id: string, token: string) { localStorage.setItem(`titlo:token:${id.toLowerCase()}`, token); }

/** Per-agreement buyer token: arrives in the share link fragment (#k=...), kept in localStorage. */
export function buyerToken(id: string): string | null {
  if (typeof window === "undefined") return null;
  const key = `titlo:token:${id.toLowerCase()}`;
  const m = window.location.hash.match(/[#&]k=([0-9a-f]{16,128})/i);
  if (m) {
    localStorage.setItem(key, m[1]!);
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return localStorage.getItem(key);
}

export interface Agreement {
  id: string; assetType: string; assetDescription: string; n: number; unitPrice: string; cashPrice: string; hpPrice: string;
  deposit: string; threshold: { num: number; den: number }; x0: string; lenderPubkey: string; lenderCkbPubkey: string; chainVersion?: 1 | 2;
  buyerPubkey: string; buyerAddress?: string; acceptance?: { address: string; at: string }; chain: { n: number; last: number };
  onchain: { agreementTx?: string; protectedTx?: string };
  /** Absent = CKB. "tNGN" = priced in tNGN (testnet) base units. */
  currency?: "tNGN";
  status: Status;
}
export interface Status {
  units_paid: number; units_refunded?: number; units_credited?: number; chain_version?: 1 | 2; units_total: number; total_paid: string; hp_price: string; remaining: string; threshold: string;
  protected: boolean; min_units_next_invoice: number | null; completed: boolean; deposit: string; instalments_paid: string; refunded: string;
  onchain: { agreement_tx: string | null; protected_tx: string | null };
  holds_pending?: { day: number; payment_hash: string; deadline?: string }[];
  cooling_off?: { days: number; ends_at: string; active: boolean };
  returned_at?: string | null;
  deposit_returned_tx?: string | null;
  /** Refund sent by the lender's node but not confirmed yet. */
  recovery_pending?: string;
}
export interface Receipt { j: number; link: string; paymentHash: string; units: number; amount: string; paidAt: string }
