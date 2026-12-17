import { bytesToHex, hexToBytes, type Hex32 } from "./hex.js";

/** SHA-256 via WebCrypto (Node >= 20 and browsers) so the same code runs in API, simulator and verifier. */
export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", data as BufferSource);
  return new Uint8Array(buf);
}

export async function sha256(h: Hex32): Promise<Hex32> {
  return bytesToHex(await sha256Bytes(hexToBytes(h)));
}

/** Apply SHA-256 `times` times. */
export async function sha256n(h: Hex32, times: number): Promise<Hex32> {
  let b = hexToBytes(h);
  for (let i = 0; i < times; i++) b = await sha256Bytes(b);
  return bytesToHex(b);
}
