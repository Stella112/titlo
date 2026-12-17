import { ccc } from "@ckb-ccc/core";
import { canonicalJson } from "./records";
import type { Sig } from "./records";

/** Hire-Purchase Act s.6 statement, signed by the lender's CKB key (same key that signs the agreement record). */
export const statementMessage = (body: unknown) => `titlo-statement-v1:${canonicalJson(body)}`;

export async function signStatement<T extends object>(signer: ccc.Signer, body: T): Promise<T & { lender_sig: Sig }> {
  const s = await signer.signMessage(statementMessage(body));
  return { ...body, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}

export async function verifyStatement(signed: { lender_sig?: Sig } & Record<string, unknown>, lenderPubkey: string) {
  const { lender_sig, ...body } = signed;
  if (!lender_sig) return { ok: false, reason: "unsigned" };
  if (lender_sig.identity.toLowerCase() !== lenderPubkey.toLowerCase()) return { ok: false, reason: "not signed by this agreement's lender" };
  try {
    const ok = await ccc.Signer.verifyMessage(statementMessage(body), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType));
    return ok ? { ok: true } : { ok: false, reason: "signature does not verify" };
  } catch { return { ok: false, reason: "signature does not verify" }; }
}
