import { ccc } from "@ckb-ccc/core";
import { canonicalJson } from "./records";

/**
 * Lender-signed completion authorisation (C29, C31): the reconciled ledger shows every instalment paid.
 * Only this unlocks a device for good. Reaching the last receipt is not enough, because a receipt survives a refund.
 */
export interface Completion { v: "titlo-completion-v1"; agreement_id: string; units_credited: number; n: number; open_disputes: 0; issued_at: number }
export interface SignedCompletion extends Completion { lender_sig: { signature: string; identity: string; signType: string } }
export const completionMessage = (c: Completion) => `titlo-completion-v1:${canonicalJson(c)}`;

export async function signCompletion(signer: ccc.Signer, c: Completion): Promise<SignedCompletion> {
  const s = await signer.signMessage(completionMessage(c));
  return { ...c, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}
export async function verifyCompletion(sc: SignedCompletion, lenderPubkey: string, agreementId: string): Promise<{ ok: boolean; reason?: string }> {
  const { lender_sig, ...c } = sc;
  if (!lender_sig || c.v !== "titlo-completion-v1") return { ok: false, reason: "not a completion authorisation" };
  if (c.agreement_id.toLowerCase() !== agreementId.toLowerCase()) return { ok: false, reason: "it is for another agreement" };
  if (lender_sig.identity.toLowerCase() !== lenderPubkey.toLowerCase()) return { ok: false, reason: "not signed by this agreement's lender" };
  if (c.n < 1 || c.units_credited !== c.n || c.open_disputes !== 0) return { ok: false, reason: "the agreement is not complete" };
  let ok = false;
  try { ok = await ccc.Signer.verifyMessage(completionMessage(c), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { ok = false; }
  return ok ? { ok } : { ok: false, reason: "signature does not verify" };
}
