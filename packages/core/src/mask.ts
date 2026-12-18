import { bytesToHex, hexToBytes, toHex32, type Hex32 } from "./hex";
import { sha256Bytes } from "./sha256";

/**
 * Masked chain invoices (build spec C14): preimage = x_j XOR SHA256("TITLO_PAD_V1" ‖ agreement_id ‖ nonce).
 * The nonce is public (it travels in the invoice description). Every invoice has a fresh one, so every invoice has a
 * fresh Fiber payment hash: an expired or cancelled invoice burns nothing, and its replacement may cover the same units.
 * An unpaid invoice shows only SHA256(preimage). XOR is its own inverse, so the payer unmasks with the same call.
 */
export const PAD_TAG = "TITLO_PAD_V1";
export async function maskLink(value: Hex32, agreementId: Hex32, nonce: Hex32): Promise<Hex32> {
  const tag = new TextEncoder().encode(PAD_TAG);
  const buf = new Uint8Array(tag.length + 64);
  buf.set(tag, 0);
  buf.set(hexToBytes(toHex32(agreementId, "agreement_id")), tag.length);
  buf.set(hexToBytes(toHex32(nonce, "nonce")), tag.length + 32);
  const pad = await sha256Bytes(buf);
  return bytesToHex(hexToBytes(toHex32(value, "value")).map((b, i) => b ^ pad[i]!)) as Hex32;
}
/** Payer side: recover x_j from the preimage received for a masked invoice. */
export const unmaskPreimage = maskLink;

export const nonceTag = (nonce: Hex32) => `titlo-nonce:${nonce}`;
/** Reads the nonce from an invoice description; undefined for unmasked (older) invoices. */
export function nonceFromDescription(d: string | undefined): Hex32 | undefined {
  const m = /titlo-nonce:(0x[0-9a-f]{64})(?![0-9a-f])/i.exec(d ?? "");
  return m ? toHex32(m[1]!, "nonce") : undefined;
}
