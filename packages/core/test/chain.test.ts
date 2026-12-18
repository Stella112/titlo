import { describe, expect, it } from "vitest";
import {
  buildChain as buildChainV, chainRoot as chainRootV, chainTop as chainTopV, CoreError, linkAt as linkAtV, sha256, sha256n,
  verifyAdvance as verifyAdvanceV, verifyLink as verifyLinkV, type Hex32, type VerifyOptions,
} from "../src/index";

// These tests pin the LEGACY v1 chain (plain SHA-256), kept for agreements created before the security review.
// v2 (domain-separated, the default) is tested in chain-v2.test.ts.
const buildChain = (s: Hex32, a: Hex32, n: number) => buildChainV(s, a, n, 1);
const chainRoot = (s: Hex32, a: Hex32, n: number) => chainRootV(s, a, n, 1);
const chainTop = (s: Hex32, a: Hex32) => chainTopV(s, a, 1);
const linkAt = (s: Hex32, a: Hex32, n: number, j: number) => linkAtV(s, a, n, j, 1);
const verifyLink = (l: Hex32, j: number, x0: Hex32, o: VerifyOptions = {}) => verifyLinkV(l, j, x0, { ...o, version: 1 });
const verifyAdvance = (nl: Hex32, nj: number, kl: Hex32, kj: number, o: VerifyOptions = {}) => verifyAdvanceV(nl, nj, kl, kj, { ...o, version: 1 });

const SEED = ("0x" + "11".repeat(32)) as Hex32;
const AID = ("0x" + "a0".repeat(32)) as Hex32;
const N = 30;

describe("sha256", () => {
  it("matches the known vector for 32 zero bytes", async () => {
    expect(await sha256(("0x" + "00".repeat(32)) as Hex32)).toBe(
      "0x66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925",
    );
  });
  it("reproduces live testnet gate (a): SHA256(payer preimage) == payment_hash", async () => {
    expect(await sha256("0x58c89d10e266da498ef530c934e966c8162f84663b108bdd5e7a7ece5dda9d84")).toBe(
      "0xd3cdc2185ad5c7a3e753e3e4d80bb4e1da1299b841d66129b4d774474a0b03f5",
    );
  });
  it("reproduces live testnet gate (e): x_2 -> x_1 (payment_hash) -> x_0", async () => {
    const x2 = "0x234db56922ff5e41a61564cdf7c841655fb2b7d49ad8f477fcd740e412eb3b80" as Hex32;
    expect(await sha256(x2)).toBe("0x83262d537e9ea3e0151541bd85f6a635a0476f7bdb43727b848b3afb10319002");
    expect(await sha256n(x2, 2)).toBe("0x6e60cf550527fa32bd60f640d5e06cd352d53ba3f24068d69bc37da6795b14a1");
    expect(await verifyLink(x2, 2, "0x6e60cf550527fa32bd60f640d5e06cd352d53ba3f24068d69bc37da6795b14a1")).toBe(true);
  });
});

describe("chain construction", () => {
  it("x_N = SHA256(seed ‖ agreement_id)", async () => {
    const top = await chainTop(SEED, AID);
    const raw = new Uint8Array(64).fill(0x11, 0, 32).fill(0xa0, 32, 64);
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
    expect(top).toBe("0x" + Array.from(d, (x) => x.toString(16).padStart(2, "0")).join(""));
    expect(await linkAt(SEED, AID, N, N)).toBe(top);
  });
  it("x_{i-1} = SHA256(x_i) for every link, and buildChain agrees with linkAt", async () => {
    const c = await buildChain(SEED, AID, N);
    expect(c).toHaveLength(N + 1);
    for (let i = 1; i <= N; i++) expect(await sha256(c[i]!)).toBe(c[i - 1]);
    for (const j of [0, 1, 7, N]) expect(await linkAt(SEED, AID, N, j)).toBe(c[j]);
    expect(await chainRoot(SEED, AID, N)).toBe(c[0]);
  });
  it("different seed or agreement id gives an unrelated chain", async () => {
    const a = await chainRoot(SEED, AID, N);
    expect(await chainRoot(("0x" + "12".repeat(32)) as Hex32, AID, N)).not.toBe(a);
    expect(await chainRoot(SEED, ("0x" + "a1".repeat(32)) as Hex32, N)).not.toBe(a);
  });
  it("rejects links beyond N and bad N", async () => {
    await expect(linkAt(SEED, AID, N, N + 1)).rejects.toMatchObject({ code: "chain_exhausted" });
    await expect(buildChain(SEED, AID, 0)).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("verifyLink (receipt vs x_0) incl. tamper cases", async () => {
  const c = await buildChain(SEED, AID, N);
  const x0 = c[0]!;
  it("accepts every genuine (x_j, j)", async () => {
    for (let j = 0; j <= N; j++) expect(await verifyLink(c[j]!, j, x0)).toBe(true);
  });
  it("rejects a wrong link (random value)", async () => {
    expect(await verifyLink(("0x" + "ff".repeat(32)) as Hex32, 5, x0)).toBe(false);
  });
  it("rejects a skipped/misindexed link (x_{j+1} claimed as j, x_{j-1} claimed as j)", async () => {
    expect(await verifyLink(c[6]!, 5, x0)).toBe(false);
    expect(await verifyLink(c[4]!, 5, x0)).toBe(false);
  });
  it("rejects a one-bit flip", async () => {
    const t = (c[5]!.slice(0, -1) + (c[5]!.endsWith("0") ? "1" : "0")) as Hex32;
    expect(await verifyLink(t, 5, x0)).toBe(false);
  });
  it("rejects a valid link against another agreement's x_0", async () => {
    const other = await chainRoot(SEED, ("0x" + "b0".repeat(32)) as Hex32, N);
    expect(await verifyLink(c[5]!, 5, other)).toBe(false);
  });
  it("rejects j > N when N is given", async () => {
    expect(await verifyLink(c[N]!, N + 1, x0, { n: N })).toBe(false);
  });
  it("throws limit_exceeded when j > maxSteps", async () => {
    await expect(verifyLink(c[20]!, 20, x0, { maxSteps: 10 })).rejects.toMatchObject({ code: "limit_exceeded" });
  });
  it("rejects malformed input", async () => {
    await expect(verifyLink("0x1234" as Hex32, 1, x0)).rejects.toBeInstanceOf(CoreError);
    await expect(verifyLink("nothex" as Hex32, 1, x0)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(verifyLink(c[1]!, -1, x0)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(verifyLink(c[1]!, 1.5, x0)).rejects.toMatchObject({ code: "invalid_input" });
  });
  it("accepts uppercase hex (normalised)", async () => {
    expect(await verifyLink(("0x" + c[3]!.slice(2).toUpperCase()) as Hex32, 3, x0)).toBe(true);
  });
});

describe("verifyAdvance (simulator incremental check)", async () => {
  const c = await buildChain(SEED, AID, N);
  it("accepts forward advances of 1 and many", async () => {
    expect(await verifyAdvance(c[4]!, 4, c[3]!, 3)).toBe(true);
    expect(await verifyAdvance(c[20]!, 20, c[3]!, 3)).toBe(true);
  });
  it("rejects replay, going backwards, wrong index and beyond N", async () => {
    expect(await verifyAdvance(c[3]!, 3, c[3]!, 3)).toBe(false);
    expect(await verifyAdvance(c[2]!, 2, c[3]!, 3)).toBe(false);
    expect(await verifyAdvance(c[5]!, 4, c[3]!, 3)).toBe(false);
    expect(await verifyAdvance(c[N]!, N + 1, c[N - 1]!, N - 1, { n: N })).toBe(false);
  });
  it("enforces the 2000-hash default cap", async () => {
    await expect(verifyAdvance(c[5]!, 2005, c[3]!, 3)).rejects.toMatchObject({ code: "limit_exceeded" });
  });
});
