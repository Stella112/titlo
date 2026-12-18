import { describe, expect, it } from "vitest";
import {
  applyPaid, buildChain as buildChainV, chainInvoiceParams, holdInvoiceParams, markIssued, minUnits as minUnitsV, newChainState, planHold,
  planInvoice as planInvoiceV, priceFor, sha256, MIN_FINAL_EXPIRY_DELTA_MS, MAX_FINAL_EXPIRY_DELTA_MS, type ChainState, type Hex32,
} from "../src/index";

// LEGACY v1 planning (payment_hash = previous chain link). v2 planning is tested in chain-v2.test.ts.
const buildChain = (s: Hex32, a: Hex32, n: number) => buildChainV(s, a, n, 1);
const planInvoice = (s: ChainState, k: number) => planInvoiceV(s, k, 1);
const minUnits = (s: ChainState) => minUnitsV(s, 1);

const SEED = ("0x" + "22".repeat(32)) as Hex32;
const AID = ("0x" + "c0".repeat(32)) as Hex32;

describe("chain ledger planning", () => {
  it("k units reveal x_{last+k} with payment_hash x_{last+k-1}; last == units paid", () => {
    let s = newChainState(10);
    const p = planInvoice(s, 3);
    expect(p).toEqual({ units: 3, preimageIndex: 3, hashIndex: 2 });
    s = applyPaid(markIssued(s, p), p);
    expect(s.last).toBe(3);
    expect(planInvoice(s, 1)).toEqual({ units: 1, preimageIndex: 4, hashIndex: 3 });
  });
  it("hold for next unit uses payment_hash x_last", () => {
    let s = newChainState(10);
    const p3 = planInvoice(s, 3);
    s = applyPaid(markIssued(s, p3), p3);
    expect(planHold(s)).toEqual({ units: 1, preimageIndex: 4, hashIndex: 3 });
  });
  it("after a cancelled hold, the burnt hash forces >= 2 units (matches live gate (e))", () => {
    let s = newChainState(10);
    const hold = planHold(s);
    s = markIssued(s, hold); // created on node, then cancelled: never paid
    expect(() => planInvoice(s, 1)).toThrow(expect.objectContaining({ code: "invoice_exists" }));
    expect(minUnits(s)).toBe(2);
    const p = planInvoice(s, 2);
    expect(p).toEqual({ units: 2, preimageIndex: 2, hashIndex: 1 });
    s = applyPaid(markIssued(s, p), p);
    expect(s.last).toBe(2);
  });
  it("reused hash is refused even if issued twice by mistake", () => {
    const s = newChainState(5);
    const p = planInvoice(s, 1);
    const s2 = markIssued(s, p);
    expect(() => markIssued(s2, p)).toThrow(expect.objectContaining({ code: "invoice_exists" }));
  });
  it("cannot pay past N, pay a stale plan, or pay an unissued invoice", () => {
    let s = newChainState(3);
    expect(() => planInvoice(s, 4)).toThrow(expect.objectContaining({ code: "chain_exhausted" }));
    const a = planInvoice(s, 1);
    const b = planInvoice(s, 2);
    s = markIssued(markIssued(s, a), b);
    s = applyPaid(s, b);
    expect(() => applyPaid(s, a)).toThrow(expect.objectContaining({ code: "invalid_input" }));
    expect(() => applyPaid(s, { units: 1, preimageIndex: 3, hashIndex: 2 })).toThrow(expect.objectContaining({ code: "invalid_input" }));
    const last = planInvoice(s, 1);
    s = applyPaid(markIssued(s, last), last);
    expect(s.last).toBe(3);
    expect(() => minUnits(s)).toThrow(expect.objectContaining({ code: "chain_exhausted" }));
  });
  it("rejects bad unit counts", () => {
    const s = newChainState(3);
    for (const k of [0, -1, 1.5, NaN]) expect(() => planInvoice(s, k)).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });
});

describe("new_invoice params (Fiber v0.10.1 field names)", async () => {
  const c = await buildChain(SEED, AID, 10);
  it("chain invoice: exact fields, Fibt, sha256, hex amounts", async () => {
    const p = planInvoice(newChainState(10), 3);
    const params = await chainInvoiceParams({
      preimage: c[p.preimageIndex]!, expectedPaymentHash: c[p.hashIndex]!, amount: priceFor(3, 100_000_000n),
      description: "titlo 3 units", expirySec: 3600,
    });
    expect(params).toEqual({
      amount: "0x11e1a300", currency: "Fibt", hash_algorithm: "sha256", allow_trampoline_routing: true, description: "titlo 3 units",
      expiry: "0xe10", payment_preimage: c[3],
    });
    expect(await sha256(params.payment_preimage!)).toBe(c[2]);
  });
  it("refuses to build when SHA256(preimage) != expected hash (wrong or skipped link)", async () => {
    await expect(chainInvoiceParams({ preimage: c[3]!, expectedPaymentHash: c[1]!, amount: 1n })).rejects.toMatchObject({ code: "hash_mismatch" });
    await expect(chainInvoiceParams({ preimage: c[4]!, expectedPaymentHash: c[2]!, amount: 1n })).rejects.toMatchObject({ code: "hash_mismatch" });
  });
  it("hold invoice: payment_hash only, never a preimage", () => {
    const h = holdInvoiceParams({ paymentHash: c[0]!, amount: 100_000_000n, expirySec: 86_400, finalExpiryDeltaMs: 86_400_000 });
    expect(h).toEqual({
      amount: "0x5f5e100", currency: "Fibt", hash_algorithm: "sha256", allow_trampoline_routing: true, expiry: "0x15180",
      final_expiry_delta: "0x5265c00", payment_hash: c[0],
    });
    expect(h).not.toHaveProperty("payment_preimage");
  });
  it("final_expiry_delta bounds follow source (160 min .. 14 days), not 16 h", () => {
    const mk = (d: number) => holdInvoiceParams({ paymentHash: c[0]!, amount: 1n, finalExpiryDeltaMs: d });
    expect(mk(MIN_FINAL_EXPIRY_DELTA_MS).final_expiry_delta).toBe("0x927c00");
    expect(mk(MAX_FINAL_EXPIRY_DELTA_MS).final_expiry_delta).toBe("0x48190800");
    expect(() => mk(MIN_FINAL_EXPIRY_DELTA_MS - 1)).toThrow(expect.objectContaining({ code: "invalid_input" }));
    expect(() => mk(MAX_FINAL_EXPIRY_DELTA_MS + 1)).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });
  it("rejects zero/negative amounts and prices", () => {
    expect(() => holdInvoiceParams({ paymentHash: c[0]!, amount: 0n })).toThrow(expect.objectContaining({ code: "invalid_input" }));
    expect(() => priceFor(1, 0n)).toThrow();
    expect(() => priceFor(0, 1n)).toThrow();
  });
});
