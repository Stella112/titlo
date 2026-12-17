import { describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { canonicalJson, decodeRecord, encodeRecord, recordPrefix, signRecord, verifyRecordSig, type AgreementBody } from "../src/index.js";

const client = new ccc.ClientPublicTestnet();
const lender = new ccc.SignerCkbPrivateKey(client, "0x" + "42".repeat(32)); // throwaway test key
const other = new ccc.SignerCkbPrivateKey(client, "0x" + "43".repeat(32));

const body: AgreementBody = {
  agreement_id: "0x" + "a1".repeat(32), network: "testnet", lender_pubkey: lender.publicKey, lender_node_pubkey: "02" + "11".repeat(32),
  x0: "0x" + "b2".repeat(32), n: 10, unit_price: "100000000", cash_price: "1000000000", hp_price: "1200000000",
  deposit: "200000000", buyer_lock_hash: "0x" + "c3".repeat(32), asset_type: "bike", threshold: "1/2",
};

describe("record encoding", () => {
  it("canonical JSON sorts keys recursively", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: "x" } })).toBe('{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}');
  });
  it("round-trips and starts with TITLO|v1|kind prefix", async () => {
    const rec = await signRecord(lender, "agreement", body);
    const data = encodeRecord("agreement", rec);
    expect(data.startsWith(recordPrefix("agreement"))).toBe(true);
    expect(recordPrefix("agreement")).toBe("0x5449544c4f0101");
    expect(decodeRecord(data)).toEqual({ kind: "agreement", record: rec });
  });
  it("ignores non-Titlo data", () => {
    expect(decodeRecord("0x")).toBeNull();
    expect(decodeRecord("0x00112233445566778899")).toBeNull();
    expect(decodeRecord(recordPrefix() + "09" + "7b7d")).toBeNull(); // unknown kind
  });
});

describe("lender signatures", () => {
  it("valid signature verifies against the lender pubkey", async () => {
    const rec = await signRecord(lender, "agreement", body);
    expect(await verifyRecordSig("agreement", rec, lender.publicKey)).toBe(true);
  });
  it("tampered field (x0, price, buyer) fails", async () => {
    const rec = await signRecord(lender, "agreement", body);
    for (const patch of [{ x0: "0x" + "b3".repeat(32) }, { hp_price: "1" }, { buyer_lock_hash: "0x" + "c4".repeat(32) }])
      expect(await verifyRecordSig("agreement", { ...rec, ...patch }, lender.publicKey)).toBe(false);
  });
  it("signature by another key, or record kind swapped, fails", async () => {
    const forged = await signRecord(other, "agreement", body);
    expect(await verifyRecordSig("agreement", forged, lender.publicKey)).toBe(false);
    const rec = await signRecord(lender, "agreement", body);
    expect(await verifyRecordSig("tender", rec as never, lender.publicKey)).toBe(false);
  });
});
