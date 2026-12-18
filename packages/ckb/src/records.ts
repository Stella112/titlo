/**
 * Titlo on-chain record format (CKB testnet data cells, owned by the lender lock).
 * Cell data = "TITLO" | 0x01 (format version) | kind byte | UTF-8 canonical JSON.
 */
export const MAGIC = "TITLO";
export const FORMAT_VERSION = 1;
export const KIND = { agreement: 1, anchor: 2, protected: 3, tender: 4, return: 5, dispute: 6, audit: 7, lender: 8 } as const;
export type RecordKind = keyof typeof KIND;
const KIND_BY_BYTE = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k])) as Record<number, RecordKind>;

export interface Sig { signature: string; identity: string; signType: string }

export interface AgreementBody {
  agreement_id: string;
  network: "testnet";
  lender_pubkey: string; // CKB secp256k1 pubkey that signs records
  lender_node_pubkey: string; // Fiber node identity
  x0: string;
  n: number;
  unit_price: string;
  cash_price: string;
  hp_price: string;
  deposit: string;
  buyer_lock_hash: string;
  asset_type: string;
  threshold: string; // "1/2" | "3/5"
  /** 2 = domain-separated chain (security review); absent = legacy v1 plain SHA-256 chain. */
  chain_version?: 2;
  /** Present only for token-priced agreements (absent = CKB shannons). Amounts are then UDT base units. */
  currency?: "tNGN";
  udt_type_script?: { code_hash: string; hash_type: string; args: string };
  /** Buyer's acceptance, signed by the buyer's CKB wallet (JoyID passkey) over acceptanceMessage(). */
  buyer_acceptance?: { address: string; message: string; signature: string; identity: string; sign_type: string };
}

/** Exact text the buyer signs to accept an agreement (shown in the wallet). */
export function acceptanceMessage(t: { agreement_id: string; x0: string; n: number; unit_price: string; hp_price: string; deposit: string; currency?: "tNGN" }): string {
  if (t.currency === "tNGN")
    return `Titlo (CKB testnet) - I accept hire-purchase agreement ${t.agreement_id}: ${t.n} instalments of ${t.unit_price} tNGN base units (tNGN testnet token, 100 units = 1 tNGN), deposit ${t.deposit}, total ${t.hp_price}. Receipt chain root ${t.x0}.`;
  return `Titlo (CKB testnet) - I accept hire-purchase agreement ${t.agreement_id}: ${t.n} instalments of ${t.unit_price} shannons, deposit ${t.deposit}, total ${t.hp_price}. Receipt chain root ${t.x0}.`;
}
export interface AnchorBody { agreement_id: string; j: number; commitment: string /* SHA256(x_j ‖ salt) */ }
/**
 * Ownership statement at the legal threshold (C30). The receipt itself stays private: `commitment` is SHA256(x_j ‖ salt).
 * `units_credited` is the reconciled figure. Records written before 18 Dec 2026 14:30 UTC carry x_j instead.
 */
export interface ProtectedBody { agreement_id: string; j: number; threshold: string; commitment?: string; units_credited?: number; terms?: string; at?: string; x_j?: string }
export interface TenderBody { agreement_id: string; tender_id: string; amount: string; method: string; at: string; record_hash: string }
export interface ReturnBody { agreement_id: string; return_id: string; reason: string; refund_amount: string; refund_payment_hash: string | null; holds_cancelled: number; at: string }

/** A dispute the buyer opened. Only a salted hash of the details goes on-chain. */
export interface DisputeBody { agreement_id: string; dispute_id: string; at: string; record_hash: string }
/** Daily commitment to the lender's audit log of money actions. */
export interface AuditBody { day: string; entries: number; head: string }

/** Registrar-signed approval of a lender (register.ts). A business name, never a person's. */
export interface LenderBody { lender_pubkey: string; lender_node_pubkey: string; name: string; network: "testnet"; at: string }

export interface BodyByKind { lender: LenderBody; agreement: AgreementBody; anchor: AnchorBody; protected: ProtectedBody; tender: TenderBody; return: ReturnBody; dispute: DisputeBody; audit: AuditBody }
export type Signed<K extends RecordKind> = BodyByKind[K] & { lender_sig: Sig };

/** Deterministic JSON: keys sorted recursively, no whitespace. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}

/** Message the lender signs for a record (everything except lender_sig). */
export function signingMessage(kind: RecordKind, body: object): string {
  return `titlo-${kind}-v${FORMAT_VERSION}:${canonicalJson(body)}`;
}

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

export function encodeRecord<K extends RecordKind>(kind: K, rec: Signed<K>): `0x${string}` {
  const json = enc.encode(canonicalJson(rec));
  const out = new Uint8Array(MAGIC.length + 2 + json.length);
  out.set(enc.encode(MAGIC), 0);
  out[MAGIC.length] = FORMAT_VERSION;
  out[MAGIC.length + 1] = KIND[kind];
  out.set(json, MAGIC.length + 2);
  return `0x${Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function recordPrefix(kind?: RecordKind): `0x${string}` {
  const bytes = [...enc.encode(MAGIC), FORMAT_VERSION, ...(kind ? [KIND[kind]] : [])];
  return `0x${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function decodeRecord(dataHex: string): { kind: RecordKind; record: Signed<RecordKind> } | null {
  const h = dataHex.startsWith("0x") ? dataHex.slice(2) : dataHex;
  if (h.length < (MAGIC.length + 2) * 2 || h.length % 2) return null;
  const b = new Uint8Array(h.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  if (dec.decode(b.subarray(0, MAGIC.length)) !== MAGIC || b[MAGIC.length] !== FORMAT_VERSION) return null;
  const kind = KIND_BY_BYTE[b[MAGIC.length + 1]!];
  if (!kind) return null;
  try { return { kind, record: JSON.parse(dec.decode(b.subarray(MAGIC.length + 2))) }; } catch { return null; }
}
