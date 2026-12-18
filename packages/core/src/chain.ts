import { CoreError } from "./errors";
import { bytesToHex, hexToBytes, toHex32, type Hex32 } from "./hex";
import { sha256n, sha256Bytes } from "./sha256";

/**
 * Titlo receipt hash chain.
 *
 * v2 (default; security review 2026-12-18, domain-separated):
 *   x_N     = SHA256("TITLO/seed/v2" ‖ seed ‖ agreement_id)
 *   x_{i-1} = SHA256("TITLO/chain/v2" ‖ x_i)          down to x_0 (committed on CKB)
 *   A normal invoice for link j uses preimage x_j and Fiber payment_hash = SHA256(x_j) (plain, untagged).
 *   Because the chain step is tagged, a payment hash is never a chain link: an unpaid invoice's public hash
 *   cannot prove or advance anything.
 * v1 (legacy, agreements created before the review): x_N = SHA256(seed ‖ id), x_{i-1} = SHA256(x_i).
 *   In v1 a k-unit invoice's payment hash x_{j-1} IS a chain link (the flaw the review identified).
 */
export const DEFAULT_MAX_VERIFY_STEPS = 2000;
export type ChainVersion = 1 | 2;
export const CHAIN_TAG = "TITLO/chain/v2";
export const SEED_TAG = "TITLO/seed/v2";
const enc = new TextEncoder();
const CHAIN_TAG_B = enc.encode(CHAIN_TAG);
const SEED_TAG_B = enc.encode(SEED_TAG);
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

/** One chain step x_i -> x_{i-1}. */
export async function chainStepBytes(x: Uint8Array, v: ChainVersion = 2): Promise<Uint8Array> {
  return sha256Bytes(v === 2 ? cat(CHAIN_TAG_B, x) : x);
}
/** Apply the chain step `times` times. */
export async function chainStepN(h: Hex32, times: number, v: ChainVersion = 2): Promise<Hex32> {
  if (v === 1) return sha256n(h, times);
  let b = hexToBytes(h);
  for (let i = 0; i < times; i++) b = await chainStepBytes(b, 2);
  return bytesToHex(b);
}

function checkN(n: number) {
  if (!Number.isSafeInteger(n) || n < 1) throw new CoreError("invalid_input", "N must be a positive integer", { n });
}
function checkJ(j: number, name = "j") {
  if (!Number.isSafeInteger(j) || j < 0) throw new CoreError("invalid_input", `${name} must be a non-negative integer`, { [name]: j });
}

export async function chainTop(seed: Hex32, agreementId: Hex32, v: ChainVersion = 2): Promise<Hex32> {
  const s = hexToBytes(toHex32(seed, "seed"));
  const a = hexToBytes(toHex32(agreementId, "agreement_id"));
  return bytesToHex(await sha256Bytes(v === 2 ? cat(SEED_TAG_B, s, a) : cat(s, a)));
}

/** x_j for 0 <= j <= N. Costs N - j hashes. */
export async function linkAt(seed: Hex32, agreementId: Hex32, n: number, j: number, v: ChainVersion = 2): Promise<Hex32> {
  checkN(n);
  checkJ(j);
  if (j > n) throw new CoreError("chain_exhausted", `link ${j} is beyond N=${n}`, { j, n });
  return chainStepN(await chainTop(seed, agreementId, v), n - j, v);
}

/** Full chain [x_0, x_1, ..., x_N]. Costs N hashes. */
export async function buildChain(seed: Hex32, agreementId: Hex32, n: number, v: ChainVersion = 2): Promise<Hex32[]> {
  checkN(n);
  const out: Hex32[] = new Array(n + 1);
  let b = hexToBytes(await chainTop(seed, agreementId, v));
  out[n] = bytesToHex(b);
  for (let i = n - 1; i >= 0; i--) {
    b = await chainStepBytes(b, v);
    out[i] = bytesToHex(b);
  }
  return out;
}

export async function chainRoot(seed: Hex32, agreementId: Hex32, n: number, v: ChainVersion = 2): Promise<Hex32> {
  return linkAt(seed, agreementId, n, 0, v);
}

export interface VerifyOptions {
  /** Upper bound on hashes computed by one call (build spec §6.1 "max j checked per call configurable"). */
  maxSteps?: number;
  /** Agreement length; links beyond N are rejected. */
  n?: number;
  /** Chain version of the agreement (default 2). */
  version?: ChainVersion;
}

/** True iff SHA256^j(link) == x_0. Throws `limit_exceeded` when j exceeds maxSteps. */
export async function verifyLink(link: Hex32, j: number, x0: Hex32, opts: VerifyOptions = {}): Promise<boolean> {
  const l = toHex32(link, "link");
  const root = toHex32(x0, "x0");
  checkJ(j);
  const max = opts.maxSteps ?? DEFAULT_MAX_VERIFY_STEPS;
  if (j > max) throw new CoreError("limit_exceeded", `j=${j} exceeds max steps ${max}`, { j, maxSteps: max });
  if (opts.n !== undefined && j > opts.n) return false;
  return (await chainStepN(l, j, opts.version ?? 2)) === root;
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
  return (await chainStepN(nl, steps, opts.version ?? 2)) === kl;
}
