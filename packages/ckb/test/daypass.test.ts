import { describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { anchorCommitment, receiptFromParams, receiptToParams, signCredential, signDayPass, verifyCredential, verifyDayPass, type AccessCredential, type DayPass } from "../src/index";

const client = new ccc.ClientPublicTestnet();
const lender = new ccc.SignerCkbPrivateKey(client, "0x" + "42".repeat(32)); // throwaway test key
const other = new ccc.SignerCkbPrivateKey(client, "0x" + "43".repeat(32));
const AG = "0x" + "a1".repeat(32);
const pass: DayPass = { agreement_id: AG, pass_id: "p1", days: 2, valid_from: 1_800_000_000_000, valid_until: 1_800_172_800_000, reason: "grace: sick" };

describe("day passes", () => {
  it("lender-signed pass verifies", async () => {
    expect(await verifyDayPass(await signDayPass(lender, pass), lender.publicKey, AG)).toEqual({ ok: true });
  });
  it("tampered days / window rejected", async () => {
    const sp = await signDayPass(lender, pass);
    expect((await verifyDayPass({ ...sp, valid_until: sp.valid_until + 86_400_000 }, lender.publicKey, AG)).ok).toBe(false);
    expect((await verifyDayPass({ ...sp, days: 3 }, lender.publicKey, AG)).ok).toBe(false);
  });
  it("pass signed by another key, or for another agreement, rejected", async () => {
    const forged = await signDayPass(other, pass);
    expect((await verifyDayPass(forged, lender.publicKey, AG)).reason).toBe("not signed by this agreement's lender");
    const spoofed = { ...forged, lender_sig: { ...forged.lender_sig, identity: lender.publicKey } };
    expect((await verifyDayPass(spoofed, lender.publicKey, AG)).ok).toBe(false);
    expect((await verifyDayPass(await signDayPass(lender, pass), lender.publicKey, "0x" + "b2".repeat(32))).ok).toBe(false);
  });
});

describe("receipt sharing + anchors", () => {
  it("share params round-trip", () => {
    const r = { v: 1 as const, a: "0x" + "11".repeat(32), j: 7, x: "0x" + "22".repeat(32), an: [{ tx: "0x" + "33".repeat(32), s: "0x" + "44".repeat(32) }] };
    expect(receiptFromParams("?" + receiptToParams(r))).toEqual(r);
    expect(receiptFromParams("a=0x00")).toBeNull();
  });
  it("v1 anchor commitment is SHA-256 over 64 bytes (legacy agreements)", async () => {
    // SHA-256 of 64 zero bytes
    expect(await anchorCommitment("0x" + "00".repeat(32), "0x" + "00".repeat(32), 1)).toBe("0xf5a5fd42d16a20302798ef6ed309979b43003d2320d9f0e8ea9831a92759fb4b");
  });
  it("v2 anchor commitment is SHA-256('TITLO/anchor/v2' ‖ x ‖ salt)", async () => {
    const pre = new Uint8Array([...new TextEncoder().encode("TITLO/anchor/v2"), ...new Uint8Array(64)]);
    const want = ccc.hexFrom(new Uint8Array(await crypto.subtle.digest("SHA-256", pre)));
    expect(await anchorCommitment("0x" + "00".repeat(32), "0x" + "00".repeat(32))).toBe(want);
  });
});

describe("access credentials (security review pt 2)", () => {
  const c: AccessCredential = { v: "titlo-access-v1", agreement_id: AG, seq: 3, units_credited: 4, n: 10, access_until: 1_800_000_000_000, permanent: false, issued_at: 1_799_000_000_000, reason: "settled" };
  it("lender-signed credential verifies; tampering, wrong lender, wrong agreement, bad permanent flag fail", async () => {
    const pk = lender.publicKey;
    const sc = await signCredential(lender, c);
    expect(await verifyCredential(sc, pk, AG)).toEqual({ ok: true });
    expect((await verifyCredential({ ...sc, units_credited: 9 }, pk, AG)).ok).toBe(false);
    expect((await verifyCredential({ ...sc, access_until: c.access_until + 86_400_000 }, pk, AG)).ok).toBe(false);
    expect((await verifyCredential(await signCredential(other, c), pk, AG)).reason).toMatch(/not signed by this agreement's lender/);
    expect((await verifyCredential(sc, pk, "0x" + "b2".repeat(32))).reason).toMatch(/another agreement/);
    expect((await verifyCredential(await signCredential(lender, { ...c, permanent: true }), pk, AG)).reason).toMatch(/permanent/);
  });
});
