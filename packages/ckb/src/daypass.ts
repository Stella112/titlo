import { ccc } from "@ckb-ccc/core";
import { canonicalJson } from "./records";

/** A lender-signed day pass: lets the (simulated) controller unlock until `valid_until` without a payment. */
export interface DayPass { agreement_id: string; pass_id: string; days: number; valid_from: number; valid_until: number; reason: string }
export interface SignedDayPass extends DayPass { lender_sig: { signature: string; identity: string; signType: string } }

export const dayPassMessage = (p: DayPass) => `titlo-daypass-v1:${canonicalJson(p)}`;

export async function signDayPass(signer: ccc.Signer, p: DayPass): Promise<SignedDayPass> {
  const s = await signer.signMessage(dayPassMessage(p));
  return { ...p, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}

/** Checks signature, signer identity (= lender pubkey from the agreement) and agreement binding. */
export async function verifyDayPass(sp: SignedDayPass, lenderPubkey: string, agreementId: string): Promise<{ ok: boolean; reason?: string }> {
  const { lender_sig, ...p } = sp;
  if (!lender_sig) return { ok: false, reason: "unsigned pass" };
  if (p.agreement_id.toLowerCase() !== agreementId.toLowerCase()) return { ok: false, reason: "pass is for another agreement" };
  if (lender_sig.identity.toLowerCase() !== lenderPubkey.toLowerCase()) return { ok: false, reason: "not signed by this agreement's lender" };
  if (!(p.valid_until > p.valid_from) || p.days < 1 || p.days > 7) return { ok: false, reason: "invalid pass window" };
  let ok = false;
  try { ok = await ccc.Signer.verifyMessage(dayPassMessage(p), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { ok = false; }
  return ok ? { ok } : { ok: false, reason: "signature does not verify" };
}
