import { describe, expect, it } from "vitest";
import { ccc, challengeRecord, readLockV3, signCompletion, testnetClient, titloLockV3Args, verifyCompletion, type Completion } from "../src/index";

const key = (b: string) => new ccc.SignerCkbPrivateKey(testnetClient(), "0x" + b.repeat(32));
const AG = "0x" + "a1".repeat(32), c: Completion = { v: "titlo-completion-v1", agreement_id: AG, units_credited: 7, n: 7, open_disputes: 0, issued_at: 1_797_600_000_000 };

describe("completion authorisation", () => {
  it("verifies for its own agreement and lender only, and only when every instalment is credited", async () => {
    const lender = key("11"), pk = lender.publicKey, s = await signCompletion(lender, c);
    expect(await verifyCompletion(s, pk, AG)).toEqual({ ok: true });
    expect((await verifyCompletion(s, pk, "0x" + "b2".repeat(32))).reason).toMatch(/another agreement/);
    expect((await verifyCompletion(await signCompletion(key("22"), c), pk, AG)).reason).toMatch(/lender/);
    expect((await verifyCompletion(await signCompletion(lender, { ...c, units_credited: 6 }), pk, AG)).reason).toMatch(/not complete/);
    expect((await verifyCompletion({ ...s, issued_at: 1 }, pk, AG)).reason).toMatch(/signature/);
    expect((await verifyCompletion({ ...c } as never, pk, AG)).ok).toBe(false);
  });
});
describe("titlo-lock v3 args", () => {
  const t = { x0: "0x" + "01".repeat(32), n: 730, buyerLockHash: "0x" + "02".repeat(32), lenderLockHash: "0x" + "03".repeat(32), windowBlocks: 60n };
  it("round-trips, 113 bytes, and refuses an empty window", () => {
    const a = titloLockV3Args(t);
    expect(ccc.bytesFrom(a).length).toBe(113);
    expect(readLockV3(a)).toEqual({ ...t, pending: false });
    expect(readLockV3(titloLockV3Args({ ...t, pending: true })).pending).toBe(true);
    expect(() => titloLockV3Args({ ...t, windowBlocks: 0n })).toThrow(/window/);
    expect(() => readLockV3("0x00")).toThrow();
  });
  it("challenge record is tag, x0, days and evidence", () => expect(ccc.bytesFrom(challengeRecord(t.x0, 2, "0x" + "04".repeat(32))).length).toBe(90));
});
