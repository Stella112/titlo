import { describe, expect, it } from "vitest";
import { applyCredit, chainRoot, linkAt, maskLink, newChainState, nonceFromDescription, nonceTag, sha256, unmaskPreimage, verifyLink, type Hex32 } from "../src/index";
const h = (b: string) => ("0x" + b.repeat(32)) as Hex32;
const seed = h("11"), id = h("22"), n1 = h("33"), n2 = h("44"), N = 7;
describe("masked chain invoices (C14)", () => {
  it("the payer recovers exactly x_j", async () => {
    const x3 = await linkAt(seed, id, N, 3);
    const pre = await maskLink(x3, id, n1);
    expect(pre).not.toBe(x3);
    expect(await unmaskPreimage(pre, id, n1)).toBe(x3);
    expect(await verifyLink(await unmaskPreimage(pre, id, n1), 3, await chainRoot(seed, id, N), { n: N })).toBe(true);
  });
  it("a replacement for the same units has a new payment hash", async () => {
    const x1 = await linkAt(seed, id, N, 1);
    expect(await sha256(await maskLink(x1, id, n1))).not.toBe(await sha256(await maskLink(x1, id, n2)));
  });
  it("leak test: an unpaid invoice's hash, masked or unmasked, verifies at no index", async () => {
    const x0 = await chainRoot(seed, id, N);
    const hash = await sha256(await maskLink(await linkAt(seed, id, N, 3), id, n1));
    for (const v of [hash, await unmaskPreimage(hash, id, n1)]) for (let j = 0; j <= N; j++) expect(await verifyLink(v, j, x0, { n: N })).toBe(false);
  });
  it("wrong nonce, wrong agreement and the raw preimage do not verify", async () => {
    const x0 = await chainRoot(seed, id, N), pre = await maskLink(await linkAt(seed, id, N, 2), id, n1);
    for (const v of [pre, await unmaskPreimage(pre, id, n2), await unmaskPreimage(pre, h("55"), n1)]) expect(await verifyLink(v, 2, x0, { n: N })).toBe(false);
  });
  it("the nonce round-trips through the invoice description", () => {
    expect(nonceFromDescription(`Titlo bike units 1-1 (testnet) ${nonceTag(n1)}`)).toBe(n1);
    expect(nonceFromDescription("Titlo bike units 1-1")).toBeUndefined();
    expect(nonceFromDescription(nonceTag(n1) + "ab")).toBeUndefined();
  });
  it("the last unit stays payable after any number of unpaid invoices", () => {
    const s = { ...newChainState(N), last: 6, issued: [6, 7] };
    expect(applyCredit(s, 1, 7).last).toBe(7);
  });
});
