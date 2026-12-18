import { describe, expect, it } from "vitest";
import {
  accessUntil, applyCredit, applyPaid, buildChain, chainInvoiceParams, chainRoot, chainTop, CHAIN_TAG, linkAt, markIssued, minUnits,
  newChainState, planInvoice, reconcile, sha256, verifyAdvance, verifyLink, type Hex32,
} from "../src/index";

const SEED = ("0x" + "33".repeat(32)) as Hex32;
const AID = ("0x" + "d0".repeat(32)) as Hex32;
const N = 20;
const hex = (b: Uint8Array) => ("0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")) as Hex32;
const raw = async (...parts: (string | Hex32)[]) => {
  const bytes = parts.flatMap((p) => (p.startsWith("0x") ? Array.from(p.slice(2).match(/../g)!, (h) => parseInt(h, 16)) : Array.from(new TextEncoder().encode(p))));
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))));
};

describe("v2 domain-separated chain (security review pt 1)", async () => {
  const c = await buildChain(SEED, AID, N);
  const x0 = c[0]!;
  it("x_N = SHA256('TITLO/seed/v2' ‖ seed ‖ id); x_{i-1} = SHA256('TITLO/chain/v2' ‖ x_i)", async () => {
    expect(await chainTop(SEED, AID)).toBe(await raw("TITLO/seed/v2", SEED, AID));
    expect(c[N]).toBe(await raw("TITLO/seed/v2", SEED, AID));
    for (let i = 1; i <= N; i++) expect(c[i - 1]).toBe(await raw(CHAIN_TAG, c[i]!));
    expect(await chainRoot(SEED, AID, N)).toBe(x0);
    for (const j of [0, 5, N]) expect(await linkAt(SEED, AID, N, j)).toBe(c[j]);
  });
  it("differs from the v1 chain for the same seed", async () => {
    expect(await chainRoot(SEED, AID, N, 1)).not.toBe(x0);
  });
  it("genuine (x_j, j) verify; v1-style plain-hash verification of a v2 link fails", async () => {
    for (let j = 0; j <= N; j++) expect(await verifyLink(c[j]!, j, x0)).toBe(true);
    expect(await verifyLink(c[5]!, 5, x0, { version: 1 })).toBe(false);
  });
  it("an UNPAID invoice's public payment hash cannot prove or advance ownership at any index", async () => {
    // Every normal invoice for link j publishes payment_hash = SHA256(x_j) (Fiber's plain hash).
    for (let j = 1; j <= N; j++) {
      const ph = await sha256(c[j]!);
      for (let i = 0; i <= N; i++) expect(await verifyLink(ph, i, x0)).toBe(false);
      // nor advance a controller/verifier that trusts (x_{j-1}, j-1)
      for (let i = j; i <= N; i++) expect(await verifyAdvance(ph, i, c[j - 1]!, j - 1)).toBe(false);
    }
  });
  it("invoice params: preimage x_j, payment_hash SHA256(x_j); a chain link as expected hash is refused", async () => {
    const p = planInvoice(newChainState(N), 3);
    expect(p).toEqual({ units: 3, preimageIndex: 3, hashIndex: 3 });
    const ok = await chainInvoiceParams({ preimage: c[3]!, expectedPaymentHash: await sha256(c[3]!), amount: 1n });
    expect(ok.payment_preimage).toBe(c[3]);
    await expect(chainInvoiceParams({ preimage: c[3]!, expectedPaymentHash: c[2]!, amount: 1n })).rejects.toMatchObject({ code: "hash_mismatch" });
  });
});

describe("v2 planning: burnt slots, holds off-chain", () => {
  it("an expired unpaid normal invoice burns only its own slot; next request of the same size must differ", () => {
    let s = newChainState(10);
    const p = planInvoice(s, 2);
    s = markIssued(s, p); // created, never paid (expired)
    expect(() => planInvoice(s, 2)).toThrow(expect.objectContaining({ code: "invoice_exists" }));
    expect(minUnits(s)).toBe(1);
    const q = planInvoice(s, 1);
    s = applyPaid(markIssued(s, q), q);
    expect(s.last).toBe(1);
  });
  it("hold credit only after settlement, in order, never past N", () => {
    let s = newChainState(5);
    s = applyCredit(s, 2, 2);
    expect(s.last).toBe(2);
    expect(() => applyCredit(s, 1, 4)).toThrow(expect.objectContaining({ code: "invalid_input" }));
    expect(() => applyCredit(s, 4, 6)).toThrow(expect.objectContaining({ code: "chain_exhausted" }));
    expect(s.issued).toEqual([]); // a hold never burns a chain slot
  });
});

describe("reconciled ledger (security review pt 2)", () => {
  it("a settled payment later refunded does not stay credited", () => {
    const r = reconcile([
      { kind: "credit", units: 3, ref: "pay1", at: "t1" },
      { kind: "credit", units: 2, ref: "pay2", at: "t2" },
      { kind: "debit", units: 2, ref: "refund-pay2", at: "t3" },
    ], 10);
    expect(r).toEqual({ credited: 5, debited: 2, net: 3 });
  });
  it("refunding more than credited is an error", () => {
    expect(() => reconcile([{ kind: "debit", units: 1, ref: "x", at: "t" }], 10)).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });
  it("access: credits extend from max(now, end); debits remove days but not below now", () => {
    const D = 86_400_000, now = 1_000 * D;
    expect(accessUntil(0, now, { creditUnits: 3 })).toBe(now + 3 * D);
    expect(accessUntil(now + 3 * D, now, { debitUnits: 2 })).toBe(now + D);
    expect(accessUntil(now + D, now, { debitUnits: 5 })).toBe(now);
  });
});
