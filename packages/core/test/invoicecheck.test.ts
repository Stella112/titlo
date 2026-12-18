import { describe, expect, it } from "vitest";
import { invoiceProblems, scriptToHex, type InvoiceTerms, type ParsedInvoice } from "../src/invoicecheck";

// A real tNGN invoice from the lender node (testnet, 18 Dec 2026), with today's description format.
const ID = "0x3cff0b0fbab09f3ef0483f57da0ce542d7db00386225f33bf3d249c01c1e70a3", NONCE = "0xf8b541b5d44a250f0ab516c1e9bc48541b89c2795e4f5c9436e5fd6583dbd98d";
const LENDER = "02281b49a2d4b8e542ceaa95036a779d19e4871caa5b922d2b3d1f13b149ccad2e";
const tngn = { code_hash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb", hash_type: "type", args: "0x92aba569c5ded4db08d80ece42f0e0072909a7cabef5f1faf2ae2c670537cc2a" };
const UDT = "0x5500000010000000300000003100000025c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb012000000092aba569c5ded4db08d80ece42f0e0072909a7cabef5f1faf2ae2c670537cc2a";
const T0 = 0x1a2894b8002, NOW = T0 + 5_000;
const inv = (o: { attrs?: Record<string, unknown>; top?: Partial<ParsedInvoice> } = {}): ParsedInvoice => {
  const a: Record<string, unknown> = {
    description: `Titlo bike 0x3cff0b0f units 2-2 (testnet) terms-v1 titlo-nonce:${NONCE}`, expiry_time: "0xe10", udt_script: UDT,
    hash_algorithm: "sha256", payee_public_key: LENDER, ...o.attrs,
  };
  return { currency: "Fibt", amount: "0x2710", signature: "180e", data: { timestamp: "0x1a2894b8002", payment_hash: "0xb1", attrs: Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => ({ [k]: v })) }, ...o.top };
};
const terms: InvoiceTerms = { agreementId: ID, lenderNodePubkey: LENDER, unitPrice: 10_000n, units: 1, udt: tngn, nonce: NONCE, paymentHash: "0xb1" };
const why = (p: ParsedInvoice, t: Partial<InvoiceTerms> = {}, now = NOW) => invoiceProblems(p, { ...terms, ...t }, now).join("; ");

describe("invoiceProblems", () => {
  it("encodes the token script the way Fiber does", () => expect(scriptToHex(tngn)).toBe(UDT));
  it("accepts the lender's own invoice", () => expect(why(inv())).toBe(""));
  it("refuses a swapped payee", () => expect(why(inv({ attrs: { payee_public_key: "03" + LENDER.slice(2) } }))).toBe("it pays someone other than your lender"));
  it("refuses a missing payee", () => expect(why(inv({ attrs: { payee_public_key: undefined } }))).toMatch(/someone other/));
  it("refuses an unsigned invoice", () => expect(why(inv({ top: { signature: null } }))).toMatch(/not signed/));
  it("refuses a mainnet invoice", () => expect(why(inv({ top: { currency: "Fibb" } }))).toMatch(/testnet/));
  it("refuses a wrong or missing amount", () => { expect(why(inv({ top: { amount: "0x2711" } }))).toMatch(/amount/); expect(why(inv({ top: { amount: null } }))).toMatch(/amount/); });
  it("refuses another token, and plain CKB for a token agreement", () => {
    expect(why(inv({ attrs: { udt_script: UDT.replace("92aba5", "92aba6") } }))).toMatch(/token/);
    expect(why(inv({ attrs: { udt_script: undefined } }))).toMatch(/token/);
    expect(why(inv(), { udt: null })).toMatch(/token/);
  });
  it("refuses an expired or nearly expired invoice", () => { expect(why(inv(), {}, T0 + 3_600_001)).toMatch(/expired/); expect(why(inv(), {}, T0 + 3_590_000)).toMatch(/expired/); });
  it("refuses another agreement, another terms version, other days and another nonce", () => {
    expect(why(inv(), { agreementId: "0xaaaaaaaa" + ID.slice(10) })).toMatch(/different agreement/);
    expect(why(inv({ attrs: { description: `Titlo bike 0x3cff0b0f units 2-2 (testnet) terms-v9 titlo-nonce:${NONCE}` } }))).toMatch(/different agreement/);
    expect(why(inv({ attrs: { description: `Titlo bike 0x3cff0b0f units 2-4 (testnet) terms-v1 titlo-nonce:${NONCE}` } }))).toMatch(/number of days/);
    expect(why(inv(), { nonce: "0x" + "00".repeat(32) })).toMatch(/one-time code/);
  });
  it("refuses another payment hash or hash algorithm", () => { expect(why(inv(), { paymentHash: "0xb2" })).toMatch(/payment hash/); expect(why(inv({ attrs: { hash_algorithm: "ckb_hash" } }))).toMatch(/wrong hash/); });
});
