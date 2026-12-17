import { CoreError } from "./errors.js";

/** 32-byte value as lowercase `0x`-prefixed hex (64 hex chars), the Fiber `Hash256` format. */
export type Hex32 = `0x${string}`;

const HEX32 = /^0x[0-9a-f]{64}$/;

export function isHex32(v: unknown): v is Hex32 {
  return typeof v === "string" && HEX32.test(v.toLowerCase());
}

/** Normalise to lowercase and validate; throws `invalid_input` otherwise. */
export function toHex32(v: unknown, name = "value"): Hex32 {
  if (!isHex32(v)) throw new CoreError("invalid_input", `${name} must be 0x-prefixed 32-byte hex`, { name });
  return v.toLowerCase() as Hex32;
}

export function hexToBytes(h: Hex32): Uint8Array {
  const s = h.slice(2);
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): Hex32 {
  let s = "0x";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s as Hex32;
}

/** u64/u128 quantities as Fiber RPC expects them: `0x`-prefixed hex, no leading zeros. */
export function toRpcHex(n: bigint | number): `0x${string}` {
  const v = BigInt(n);
  if (v < 0n) throw new CoreError("invalid_input", "amount must be non-negative");
  return `0x${v.toString(16)}`;
}
