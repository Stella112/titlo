import { ccc } from "@ckb-ccc/core";
import { verifyMeterLink, type Hex32 } from "@titlo/core";
import { canonicalJson, type Sig } from "./records";

/** A paid batch of usage units, signed by the provider and valid on one meter only (C34, C38). */
export interface MeterSession {
  v: "titlo-meter-v1"; session_id: string; agreement_id: string; meter_id: string; unit: string; units: number;
  /** Root of the customer's own spending chain. */
  root: string;
  /** Rises with every batch, so an old batch cannot be loaded again. */
  seq: number; payment_hash: string; issued_at: number; valid_until: number;
}
export interface SignedMeterSession extends MeterSession { lender_sig: Sig }
export const meterMessage = (s: MeterSession) => `titlo-meter-v1:${canonicalJson(s)}`;
export async function signMeterSession(signer: ccc.Signer, s: MeterSession): Promise<SignedMeterSession> {
  const g = await signer.signMessage(meterMessage(s));
  return { ...s, lender_sig: { signature: g.signature, identity: g.identity, signType: g.signType } };
}

/** What the meter remembers. It works offline. */
export interface MeterState { agreementId: string; meterId: string; lenderPubkey: string; lastSeq: number; batches: Record<string, { unit: string; units: number; used: number; link: string; validUntil: number }> }
export const newMeter = (agreementId: string, meterId: string, lenderPubkey: string): MeterState => ({ agreementId, meterId, lenderPubkey, lastSeq: 0, batches: {} });
type Out = { ok: true; state: MeterState } | { ok: false; reason: string };

export async function meterLoad(m: MeterState, sc: SignedMeterSession, now = Date.now()): Promise<Out> {
  const { lender_sig, ...s } = sc, no = (reason: string): Out => ({ ok: false, reason });
  if (!lender_sig || s.v !== "titlo-meter-v1") return no("not a usage batch");
  if (s.agreement_id.toLowerCase() !== m.agreementId.toLowerCase()) return no("this batch is for another agreement");
  if (s.meter_id !== m.meterId) return no("this batch is for another meter");
  if (lender_sig.identity.toLowerCase() !== m.lenderPubkey.toLowerCase()) return no("not signed by this agreement's provider");
  if (!Number.isSafeInteger(s.seq) || s.seq <= m.lastSeq) return no("this batch was already loaded or is older");
  if (s.valid_until <= now) return no("this batch has expired");
  let ok = false;
  try { ok = await ccc.Signer.verifyMessage(meterMessage(s), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { ok = false; }
  if (!ok) return no("the signature does not match");
  return { ok: true, state: { ...m, lastSeq: s.seq, batches: { ...m.batches, [s.session_id]: { unit: s.unit, units: s.units, used: 0, link: s.root, validUntil: s.valid_until } } } };
}
/** Use units up to number k: the customer releases y_k. */
export async function meterSpend(m: MeterState, sessionId: string, k: number, link: string, now = Date.now()): Promise<Out> {
  const b = m.batches[sessionId];
  if (!b) return { ok: false, reason: "this batch is not loaded on this meter" };
  if (b.validUntil <= now) return { ok: false, reason: "this batch has expired" };
  if (!Number.isSafeInteger(k) || k <= b.used) return { ok: false, reason: "those units were already used" };
  if (k > b.units) return { ok: false, reason: "more units than were paid for" };
  if (!(await verifyMeterLink(sessionId as Hex32, link, k, b.link, b.used))) return { ok: false, reason: "the customer did not release those units" };
  return { ok: true, state: { ...m, batches: { ...m.batches, [sessionId]: { ...b, used: k, link: link.toLowerCase() } } } };
}

/** Signed receipt for a payment outside the instalments (audit, metered units, care step). It never counts toward ownership. */
export interface SideReceipt { v: "titlo-side-receipt-v1"; purpose: string; ref: string; payment_hash: string; amount: string; currency: string; content_hash: string | null; settled_at: string; network: "testnet" }
export type SignedSideReceipt = SideReceipt & { lender_sig: Sig };
const sideMessage = (r: SideReceipt) => `titlo-side-receipt-v1:${canonicalJson(r)}`;
export async function signSideReceipt(signer: ccc.Signer, r: SideReceipt): Promise<SignedSideReceipt> {
  const g = await signer.signMessage(sideMessage(r));
  return { ...r, lender_sig: { signature: g.signature, identity: g.identity, signType: g.signType } };
}
export async function verifySideReceipt(sr: SignedSideReceipt, pubkey: string): Promise<boolean> {
  const { lender_sig, ...r } = sr;
  if (!lender_sig || lender_sig.identity.toLowerCase() !== pubkey.toLowerCase()) return false;
  try { return await ccc.Signer.verifyMessage(sideMessage(r), new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType)); } catch { return false; }
}
