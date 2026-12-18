import { ccc } from "@ckb-ccc/core";
import { bytesToHex, hexToBytes, sha256Bytes, verifyLink, type Hex32 } from "@titlo/core";
import { readRecord, EXPLORER } from "./chain";
import type { AgreementBody } from "./records";

const HEX32 = /^0x[0-9a-fA-F]{64}$/;

const ANCHOR_TAG = new TextEncoder().encode("TITLO/anchor/v2");
/** Anchor commitment. v2: SHA256("TITLO/anchor/v2" ‖ x_j ‖ salt); v1 (legacy): SHA256(x_j ‖ salt). */
export async function anchorCommitment(link: string, salt: string, v: 1 | 2 = 2): Promise<Hex32> {
  const pre = v === 2 ? ANCHOR_TAG : new Uint8Array(0);
  const buf = new Uint8Array(pre.length + 64);
  buf.set(pre, 0);
  buf.set(hexToBytes(link as Hex32), pre.length);
  buf.set(hexToBytes(salt as Hex32), pre.length + 32);
  return bytesToHex(await sha256Bytes(buf));
}

export interface ReceiptInput {
  agreementTx: string;
  link: string;
  j: number;
  anchors?: { tx: string; salt: string }[];
  protectedTx?: string;
  /** Salt of the Protected record's commitment; the buyer shares it only when they want the link to the receipt proven. */
  protectedSalt?: string;
}

export interface VerifyResult {
  source: "ckb-testnet";
  agreement_tx: string; agreement_block: string | null; agreement_status: string; explorer: string;
  agreement_id: string; asset_type: string; lender_pubkey: string; lender_sig_valid: boolean;
  buyer_lock_hash: string; buyer_accepted: boolean;
  x0: string; n: number; unit_price: string; deposit: string; hp_price: string; threshold: string;
  /** "CKB" (shannons) or "tNGN" (base units, 2 decimals), from the signed agreement record. */
  currency: "CKB" | "tNGN";
  /** 1 = legacy plain SHA-256 chain, 2 = domain-separated (TITLO/chain/v2). */
  chain_version: 1 | 2;
  j: number; receipt_valid: boolean; reason: string | null;
  units_proven: number; total_paid_proven: string; remaining: string;
  protected_by_receipt: boolean; completed: boolean;
  anchors: { tx: string; kind: string | null; sig_valid: boolean; j: number | null; block: string | null; commitment_matches: boolean }[];
  protected_record: { tx: string; kind: string | null; sig_valid: boolean; j: number | null; block: string | null; link_valid: boolean; /** Lender-signed reconciled days reach the legal threshold. */ statement_valid: boolean; units_credited: number | null; private: boolean } | null;
}

export class VerifyError extends Error {
  constructor(public code: "not_found" | "invalid_input", message: string) { super(message); }
}

/**
 * Verify a Titlo receipt using only CKB testnet data: the lender-signed agreement cell (x0, terms)
 * and optional anchor / protected cells. No Titlo server is trusted.
 */
export async function verifyReceipt(client: ccc.Client, i: ReceiptInput, opts: { maxSteps?: number } = {}): Promise<VerifyResult> {
  if (!HEX32.test(i.agreementTx)) throw new VerifyError("invalid_input", "agreement tx must be 0x + 64 hex");
  if (!Number.isSafeInteger(i.j) || i.j < 0) throw new VerifyError("invalid_input", "j must be a non-negative integer");
  const ag = await readRecord(client, i.agreementTx);
  if (!ag || ag.kind !== "agreement") throw new VerifyError("not_found", "no Titlo agreement record in that transaction");
  const rec = ag.record as unknown as AgreementBody;
  const lender = rec.lender_pubkey;
  const version = rec.chain_version === 2 ? 2 : 1;

  let reason: string | null = null;
  let linkOk = false;
  if (!ag.sigValid) reason = "agreement record signature invalid";
  else if (!HEX32.test(i.link)) reason = "receipt is not a 32-byte hex value";
  else if (i.j > rec.n) reason = `j=${i.j} is beyond N=${rec.n}`;
  else {
    try { linkOk = await verifyLink(i.link.toLowerCase() as Hex32, i.j, rec.x0 as Hex32, { n: rec.n, maxSteps: opts.maxSteps ?? 2000, version }); }
    catch (e) { reason = (e as Error).message; }
    if (!linkOk && !reason) reason = `hashing the receipt ${i.j} times does not give the on-chain x0`;
  }
  const receiptValid = ag.sigValid && linkOk;

  const anchors: VerifyResult["anchors"] = [];
  for (const an of i.anchors ?? []) {
    const r = HEX32.test(an.tx) ? await readRecord(client, an.tx, lender) : null;
    const b = r?.record as unknown as { agreement_id: string; j: number; commitment: string } | undefined;
    const matches = !!r && r.kind === "anchor" && r.sigValid && b!.agreement_id === rec.agreement_id && b!.j === i.j
      && HEX32.test(an.salt) && HEX32.test(i.link) && (await anchorCommitment(i.link.toLowerCase(), an.salt.toLowerCase(), version)) === b!.commitment;
    anchors.push({ tx: an.tx, kind: r?.kind ?? null, sig_valid: r?.sigValid ?? false, j: b?.j ?? null, block: r?.blockNumber ?? null, commitment_matches: matches });
  }

  let prot: VerifyResult["protected_record"] = null;
  if (i.protectedTx) {
    const r = HEX32.test(i.protectedTx) ? await readRecord(client, i.protectedTx, lender) : null;
    const b = r?.record as unknown as import("./records").ProtectedBody | undefined;
    let linkValid = false, statement = false;
    if (r && r.kind === "protected" && r.sigValid && b!.agreement_id === rec.agreement_id) {
      const [pn, pd] = rec.threshold.split("/").map(BigInt) as [bigint, bigint], u = b!.units_credited ?? b!.j;
      statement = Number.isSafeInteger(u) && u >= 0 && u <= rec.n && (BigInt(rec.deposit) + BigInt(u) * BigInt(rec.unit_price)) * pd >= BigInt(rec.hp_price) * pn;
      if (b!.commitment) linkValid = receiptValid && i.j === b!.j && HEX32.test(i.protectedSalt ?? "") && (await anchorCommitment(i.link.toLowerCase(), i.protectedSalt!.toLowerCase(), version)) === b!.commitment;
      else try { linkValid = await verifyLink(b!.x_j as Hex32, b!.j, rec.x0 as Hex32, { n: rec.n, version }); } catch { linkValid = false; }
    }
    prot = { tx: i.protectedTx, kind: r?.kind ?? null, sig_valid: r?.sigValid ?? false, j: b?.j ?? null, block: r?.blockNumber ?? null, link_valid: linkValid, statement_valid: statement, units_credited: b ? b.units_credited ?? b.j : null, private: !!b?.commitment };
  }

  const units = receiptValid ? i.j : 0;
  const paid = BigInt(rec.deposit) + BigInt(units) * BigInt(rec.unit_price);
  const hp = BigInt(rec.hp_price);
  const [num, den] = rec.threshold.split("/").map((x) => BigInt(x)) as [bigint, bigint];
  return {
    source: "ckb-testnet", agreement_tx: i.agreementTx, agreement_block: ag.blockNumber, agreement_status: ag.status, explorer: EXPLORER + i.agreementTx,
    agreement_id: rec.agreement_id, asset_type: rec.asset_type, lender_pubkey: lender, lender_sig_valid: ag.sigValid,
    buyer_lock_hash: rec.buyer_lock_hash, buyer_accepted: !!rec.buyer_acceptance,
    chain_version: version, x0: rec.x0, n: rec.n, unit_price: rec.unit_price, deposit: rec.deposit, hp_price: rec.hp_price, threshold: rec.threshold, currency: rec.currency === "tNGN" ? "tNGN" : "CKB",
    j: i.j, receipt_valid: receiptValid, reason: receiptValid ? null : reason,
    units_proven: units, total_paid_proven: paid.toString(), remaining: (hp > paid ? hp - paid : 0n).toString(),
    protected_by_receipt: receiptValid && paid * den >= hp * num, completed: receiptValid && i.j === rec.n,
    anchors, protected_record: prot,
  };
}

/** Portable receipt for sharing (link / QR): everything a verifier needs, nothing secret. */
export interface SharedReceipt { v: 1; a: string /* agreement tx */; j: number; x: string; an?: { tx: string; s: string }[]; p?: string }
export function receiptToParams(r: SharedReceipt): string {
  const q = new URLSearchParams({ a: r.a, j: String(r.j), x: r.x });
  for (const an of r.an ?? []) { q.append("an", an.tx); q.append("s", an.s); }
  if (r.p) q.set("p", r.p);
  return q.toString();
}
export function receiptFromParams(qs: string): SharedReceipt | null {
  const q = new URLSearchParams(qs.startsWith("?") ? qs.slice(1) : qs);
  const a = q.get("a"), x = q.get("x"), j = q.get("j");
  if (!a || !x || j === null) return null;
  const tx = q.getAll("an"), s = q.getAll("s");
  return { v: 1, a, x, j: Number(j), ...(tx.length ? { an: tx.map((t, k) => ({ tx: t, s: s[k] ?? "" })) } : {}), ...(q.get("p") ? { p: q.get("p")! } : {}) };
}
