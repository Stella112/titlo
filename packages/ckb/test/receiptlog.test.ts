import { beforeAll, describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { allocate, receiptHash, signReceiptEvent, verifyReceiptLog, type ReceiptType, type SignedReceiptEvent } from "../src/index";
const client = new ccc.ClientPublicTestnet();
const lender = new ccc.SignerCkbPrivateKey(client, "0x" + "01".repeat(32)), other = new ccc.SignerCkbPrivateKey(client, "0x" + "02".repeat(32));
const id = "0x" + "aa".repeat(32);
let log: SignedReceiptEvent[] = [];
async function build(signer: ccc.Signer, items: [ReceiptType, string, number][]) {
  const out: SignedReceiptEvent[] = [];
  for (const [type, amount, units] of items) out.push(await signReceiptEvent(signer, { v: "titlo-receipt-v1", agreement_id: id, agreement_version: "2:0x00", seq: out.length + 1, type, key: `${type}:${out.length}`, payment_hash: null, amount, currency: "tNGN", units,
    allocation: allocate(type === "paid" ? { ownership: amount } : type === "refunded" ? { refund: amount } : {}), at: "2026-12-18T00:00:00Z", prev: out.length ? await receiptHash(out.at(-1)!) : null }));
  return out;
}
const check = (l: SignedReceiptEvent[], last?: string) => verifyReceiptLog(l, lender.publicKey, id, last);
beforeAll(async () => { log = await build(lender, [["paid", "300", 3], ["held", "100", 1], ["cancelled", "100", 1], ["refunded", "100", 1]]); });
describe("signed receipt log (C13)", () => {
  it("accepts a valid log and reconciles units", async () => expect(await check(log)).toMatchObject({ ok: true, count: 4, units: 2 }));
  it("rejects a changed amount", async () => expect((await check(log.map((e, i) => (i ? e : { ...e, amount: "400", allocation: allocate({ ownership: "400" }) })))).ok).toBe(false));
  it("rejects a removed, reordered or repeated entry", async () => {
    expect((await check([log[0]!, log[2]!, log[3]!])).ok).toBe(false);
    expect((await check([log[1]!, log[0]!, log[2]!, log[3]!])).ok).toBe(false);
    expect((await check([...log, log[3]!])).ok).toBe(false);
  });
  it("rejects another signer and another agreement", async () => {
    expect((await check(await build(other, [["paid", "100", 1]]))).ok).toBe(false);
    expect((await verifyReceiptLog(log, lender.publicKey, "0x" + "bb".repeat(32))).ok).toBe(false);
  });
  it("detects entries cut off the end when the latest hash is known", async () => {
    expect((await check(log.slice(0, 3), await receiptHash(log[3]!))).ok).toBe(false);
    expect((await check(log, await receiptHash(log[3]!))).ok).toBe(true);
  });
});
