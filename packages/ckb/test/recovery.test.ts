import { describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { afterSettlement, buildClaim, parseSettlement, settlementKeyFromState } from "../src/recovery";

const enc = new TextEncoder();
const h = (salt: string, d: Uint8Array) => ccc.bytesFrom(ccc.hashCkb(ccc.bytesConcat(enc.encode(salt), d)));
const client = new ccc.ClientPublicTestnet();
const key = "0x" + "07".repeat(32);
const mine = ccc.hashCkb(new ccc.SignerCkbPrivateKey(client, key).publicKey).slice(2, 42);
const prefix = "10000000100000001000000010000000", slot = (pk: string, amt: string) => pk + amt.padEnd(32, "0");

describe("old channel recovery", () => {
  it("finds the settlement key only where the derivation matches", () => {
    const f = new Uint8Array(32).fill(5), t = h("HTLC base key", f), m = h("musig nocne", t);
    const noise = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) & 255);
    expect(settlementKeyFromState(ccc.bytesConcat(noise, f, t, m, noise))).toBe(ccc.hexFrom(t));
    const bad = m.slice(); bad[0] = bad[0]! ^ 1;
    expect(settlementKeyFromState(ccc.bytesConcat(noise, f, t, bad, noise))).toBeNull();
  });
  it("reads a settlement and works out what is left", () => {
    const script = "00" + slot("aa".repeat(20), "10") + slot(mine, "20");
    const s = parseSettlement("0x" + prefix + "01" + script + "fe00" + "00".repeat(65), 57)!;
    expect(s).toEqual({ htlcs: 0, script, unlock: 0xfe });
    expect(afterSettlement(s)).toBe("00" + "00".repeat(36) + slot(mine, "20"));
    expect(parseSettlement("0x" + prefix + "00" + "00".repeat(100), 57)).toBeNull(); // a penalty
    expect(parseSettlement("0x1234", 57)).toBeNull();
  });
  it("pays the claim to the given lock, less a small fee, signed by the settlement key", async () => {
    const to = ccc.Script.from({ codeHash: "0x" + "01".repeat(32), hashType: "type", args: "0x" + "02".repeat(20) });
    const type = ccc.Script.from({ codeHash: "0x" + "03".repeat(32), hashType: "type", args: "0x" + "04".repeat(32) });
    const c = { outPoint: ccc.OutPoint.from({ txHash: "0x" + "05".repeat(32), index: 0 }), output: ccc.CellOutput.from({ capacity: 20_000_000_000n, lock: to, type }), data: "0x10270000000000000000000000000000" as const, script: "00" + "00".repeat(36) + slot(mine, "20"), unlock: 0xff, cellDeps: [] };
    const tx = await buildClaim(client, c, key, to);
    expect(tx.outputs.length).toBe(1);
    expect(tx.outputs[0]!.type!.eq(type)).toBe(true);
    expect(tx.outputsData[0]).toBe(c.data);
    const fee = c.output.capacity - tx.outputs[0]!.capacity;
    expect(fee > 0n && fee < 10_000n).toBe(true);
    expect(tx.witnesses[0]!.startsWith("0x" + prefix + "01" + c.script + "ff00")).toBe(true);
    expect(tx.witnesses[0]!.length).toBe(2 + 2 * (16 + 1 + 73 + 2 + 65));
    await expect(buildClaim(client, { ...c, output: ccc.CellOutput.from({ capacity: 6_000_000_000n, lock: to, type }) }, key, to)).rejects.toThrow("Too little CKB");
  });
});
