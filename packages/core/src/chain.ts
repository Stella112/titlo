import { CoreError } from "./errors.js";
import { bytesToHex, hexToBytes, toHex32, type Hex32 } from "./hex.js";
import { sha256n, sha256Bytes } from "./sha256.js";

/**
 * Titlo receipt hash chain (CLAUDE.md §6.1):
 *   x_N = SHA256(seed ‖ agreement_id)          (seed and agreement_id are 32 bytes each)
 *   x_{i-1} = SHA256(x_i)  down to x_0         (x_0 is committed on CKB)
 * Paying unit j reveals x_j; anyone can check SHA256^j(x_j) == x_0.
 */
export const DEFAULT_MAX_VERIFY_STEPS = 2000;

function checkN(n: number) {
  if (!Number.isSafeInteger(n) || n < 1) throw new CoreError("invalid_input", "N must be a positive integer", { n });
}
function checkJ(j: number, name = "j") {
  if (!Number.isSafeInteger(j) || j < 0) throw new CoreError("invalid_input", `${name} must be a non-negative integer`, { [name]: j });
}

export async function chainTop(seed: Hex32, agreementId: Hex32): Promise<Hex32> {
  const s = hexToBytes(toHex32(seed, "seed"));
  const a = hexToBytes(toHex32(agreementId, "agreement_id"));
  const buf = new Uint8Array(64);
  buf.set(s, 0);
  buf.set(a, 32);
  return bytesToHex(await sha256Bytes(buf));
}

/** x_j for 0 <= j <= N. Costs N - j hashes. */
export async function linkAt(seed: Hex32, agreementId: Hex32, n: number, j: number): Promise<Hex32> {
  checkN(n);
  checkJ(j);
  if (j > n) throw new CoreError("chain_exhausted", `link ${j} is beyond N=${n}`, { j, n });
  return sha256n(await chainTop(seed, agreementId), n - j);
}

/** Full chain [x_0, x_1, ..., x_N]. Costs N hashes. */
export async function buildChain(seed: Hex32, agreementId: Hex32, n: number): Promise<Hex32[]> {
  checkN(n);
  const out: Hex32[] = new Array(n + 1);
  let b = hexToBytes(await chainTop(seed, agreementId));
  out[n] = bytesToHex(b);
  for (let i = n - 1; i >= 0; i--) {
    b = await sha256Bytes(b);
    out[i] = bytesToHex(b);
  }
  return out;
}

export async function chainRoot(seed: Hex32, agreementId: Hex32, n: number): Promise<Hex32> {
  return linkAt(seed, agreementId, n, 0);
}

export interface VerifyOptions {
  /** Upper bound on hashes computed by one call (CLAUDE.md §6.1 "max j checked per call configurable"). */
  maxSteps?: number;
  /** Agreement length; links beyond N are rejected. */
  n?: number;
}

/** True iff SHA256^j(link) == x_0. Throws `limit_exceeded` when j exceeds maxSteps. */
export async function verifyLink(link: Hex32, j: number, x0: Hex32, opts: VerifyOptions = {}): Promise<boolean> {
  const l = toHex32(link, "link");
  const root = toHex32(x0, "x0");
  checkJ(j);
  const max = opts.maxSteps ?? DEFAULT_MAX_VERIFY_STEPS;
  if (j > max) throw new CoreError("limit_exceeded", `j=${j} exceeds max steps ${max}`, { j, maxSteps: max });
  if (opts.n !== undefined && j > opts.n) return false;
  return (await sha256n(l, j)) === root;
}

/**
 * Incremental check used by the bike simulator: given a trusted (knownLink, knownJ),
 * accept (newLink, newJ) iff newJ > knownJ and SHA256^(newJ-knownJ)(newLink) == knownLink.
 */
export async function verifyAdvance(
  newLink: Hex32,
  newJ: number,
  knownLink: Hex32,
  knownJ: number,
  opts: VerifyOptions = {},
): Promise<boolean> {
  const nl = toHex32(newLink, "newLink");
  const kl = toHex32(knownLink, "knownLink");
  checkJ(newJ, "newJ");
  checkJ(knownJ, "knownJ");
  if (newJ <= knownJ) return false;
  if (opts.n !== undefined && newJ > opts.n) return false;
  const steps = newJ - knownJ;
  const max = opts.maxSteps ?? DEFAULT_MAX_VERIFY_STEPS;
  if (steps > max) throw new CoreError("limit_exceeded", `advance of ${steps} exceeds max steps ${max}`, { steps, maxSteps: max });
  return (await sha256n(nl, steps)) === kl;
}
