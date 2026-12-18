import { CoreError } from "./errors";
import { bytesToHex, hexToBytes, toHex32, type Hex32 } from "./hex";
import { sha256Bytes } from "./sha256";

/**
 * Usage credentials (C34). The CUSTOMER makes a secret and a chain y_units -> ... -> y_0 (the root). Only the root is
 * handed over, before paying. Using unit k means revealing y_k, so nobody else can claim units the customer did not
 * release. This chain is separate from the repayment chain: it never proves ownership progress.
 */
export const METER_TAG = "TITLO/meter/v1";
export const MAX_METER_UNITS = 500;
const TAG = new TextEncoder().encode(METER_TAG);

async function step(session: Uint8Array, x: Uint8Array) {
  const b = new Uint8Array(TAG.length + 64);
  b.set(TAG, 0); b.set(session, TAG.length); b.set(x, TAG.length + 32);
  return sha256Bytes(b);
}
async function walk(session: Hex32, from: Hex32, times: number): Promise<Hex32> {
  const s = hexToBytes(toHex32(session, "session_id"));
  let x = hexToBytes(toHex32(from, "link"));
  for (let i = 0; i < times; i++) x = await step(s, x);
  return bytesToHex(x);
}
const whole = (n: number, lo: number, hi: number, name: string) => {
  if (!Number.isSafeInteger(n) || n < lo || n > hi) throw new CoreError("invalid_input", `${name} must be a whole number from ${lo} to ${hi}`, { [name]: n });
};

/** y_k: released by the customer to use units up to k. k = 0 gives the root to commit to. */
export async function meterLink(secret: Hex32, session: Hex32, units: number, k: number): Promise<Hex32> {
  whole(units, 1, MAX_METER_UNITS, "units"); whole(k, 0, units, "k");
  return walk(session, secret, units - k + 1);
}
/** True when `link` is y_k of the chain whose y_fromK is `fromLink` (use the root with fromK = 0). */
export async function verifyMeterLink(session: Hex32, link: string, k: number, fromLink: string, fromK = 0): Promise<boolean> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(link) || !Number.isSafeInteger(k) || !Number.isSafeInteger(fromK) || k <= fromK || k > MAX_METER_UNITS) return false;
  return (await walk(session, link.toLowerCase() as Hex32, k - fromK)) === fromLink.toLowerCase();
}
