import { ccc } from "@ckb-ccc/core";
import { canonicalJson } from "./records";

/**
 * Signed device-access credential (security review pt 2/3). Issued by the lender only from the reconciled ownership
 * ledger, after verified settlement (or after a refund, with less access). The device controller accepts only these,
 * never raw receipts: a receipt proves a payment happened, a credential says what access the ledger grants now.
 * `seq` is strictly increasing per agreement, so a newer credential (even one granting less after a refund) replaces
 * an older one, and an old one cannot be replayed.
 */
export interface AccessCredential {
  v: "titlo-access-v1";
  agreement_id: string;
  seq: number;
  /** Reconciled units: credited (settled) minus refunded. */
  units_credited: number;
  n: number;
  /** Access ends at this time (ms since epoch). */
  access_until: number;
  /** Ownership complete (units_credited == n): unlock permanently. */
  permanent: boolean;
  issued_at: number;
  reason: string;
}
export interface SignedAccessCredential extends AccessCredential { lender_sig: { signature: string; identity: string; signType: string } }

export const credentialMessage = (c: AccessCredential) => `titlo-access-v1:${canonicalJson(c)}`;

export async function signCredential(signer: ccc.Signer, c: AccessCredential): Promise<SignedAccessCredential> {
  const s = await signer.signMessage(credentialMessage(c));
  return { ...c, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}

/** Signature, signer (= the agreement's lender key), agreement binding, and internal consistency. */
export async function verifyCredential(sc: SignedAccessCredential, lenderPubkey: string, agreementId: string): Promise<{ ok: boolean; reason?: string }> {
  const { lender_sig, ...c } = sc;
  if (!lender_sig) return { ok: false, reason: "unsigned credential" };
  if (c.v !== "titlo-access-v1") return { ok: false, reason: "unknown credential version" };
  if (c.agreement_id.toLowerCase() !== agreementId.toLowerCase()) return { ok: false, reason: "credential is for another agreement" };
  if (lender_sig.identity.toLowerCase() !== lenderPubkey.toLowerCase()) return { ok: false, reason: "not signed by this agreement's lender" };
  if (!Number.isSafeInteger(c.seq) || c.seq < 1 || !Number.isSafeInteger(c.units_credited) || c.units_credited < 0 || c.units_credited > c.n)
    return { ok: false, reason: "malformed credential" };
  if (c.permanent !== (c.units_credited === c.n)) return { ok: false, reason: "permanent flag inconsistent with units" };
  let ok = false;
  try { ok = await ccc.Signer.verifyMessage(credentialMessage(c), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { ok = false; }
  return ok ? { ok } : { ok: false, reason: "signature does not verify" };
}
