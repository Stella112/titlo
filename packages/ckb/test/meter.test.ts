import { expect, test } from "vitest";
import { meterLink, type Hex32 } from "@titlo/core";
import { ccc, meterLoad, meterSpend, newMeter, signMeterSession, signSideReceipt, testnetClient, verifySideReceipt, type MeterSession } from "../src";
const h = (b: string) => ("0x" + b.repeat(32)) as Hex32, A = h("aa"), SID = h("22"), SECRET = h("11");
const provider = new ccc.SignerCkbPrivateKey(testnetClient(), h("01")), other = new ccc.SignerCkbPrivateKey(testnetClient(), h("02"));
const body = async (x: Partial<MeterSession> = {}): Promise<MeterSession> => ({ v: "titlo-meter-v1", session_id: SID, agreement_id: A, meter_id: "m1", unit: "kWh", units: 10, root: await meterLink(SECRET, SID, 10, 0), seq: 1, payment_hash: h("33"), issued_at: 1, valid_until: Date.now() + 1e6, ...x });
const meter = () => newMeter(A, "m1", provider.publicKey);
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? "ok" : r.reason!);
test("loads a paid batch and counts units down", async () => {
  const l = await meterLoad(meter(), await signMeterSession(provider, await body())); if (!l.ok) throw new Error(l.reason);
  const s = await meterSpend(l.state, SID, 4, await meterLink(SECRET, SID, 10, 4)); if (!s.ok) throw new Error(s.reason);
  expect(s.state.batches[SID]!.used).toBe(4);
  expect(reason(await meterSpend(s.state, SID, 4, await meterLink(SECRET, SID, 10, 4)))).toMatch(/already used/);
  expect(reason(await meterSpend(s.state, SID, 3, await meterLink(SECRET, SID, 10, 3)))).toMatch(/already used/);
  expect(reason(await meterSpend(s.state, SID, 11, h("55")))).toMatch(/more units/);
  expect(reason(await meterSpend(s.state, SID, 5, h("55")))).toMatch(/did not release/);
  expect((await meterSpend(s.state, SID, 10, await meterLink(SECRET, SID, 10, 10))).ok).toBe(true);
  expect(reason(await meterLoad(s.state, await signMeterSession(provider, await body())))).toMatch(/already loaded/);
});
test("refuses another meter, agreement, signer, an expired or altered batch", async () => {
  const L = async (x: Partial<MeterSession>, by = provider) => reason(await meterLoad(meter(), await signMeterSession(by, await body(x))));
  expect(await L({ meter_id: "m2" })).toMatch(/another meter/);
  expect(await L({ agreement_id: h("bb") })).toMatch(/another agreement/);
  expect(await L({}, other)).toMatch(/not signed by/);
  expect(await L({ valid_until: 5 })).toMatch(/expired/);
  expect(reason(await meterLoad(meter(), { ...(await signMeterSession(provider, await body())), units: 500 }))).toMatch(/signature/);
});
test("side receipt signature", async () => {
  const r = await signSideReceipt(provider, { v: "titlo-side-receipt-v1", purpose: "audit", ref: "x", payment_hash: h("33"), amount: "1", currency: "CKB", content_hash: null, settled_at: "t", network: "testnet" });
  expect(await verifySideReceipt(r, provider.publicKey)).toBe(true);
  expect(await verifySideReceipt({ ...r, amount: "2" }, provider.publicKey)).toBe(false);
  expect(await verifySideReceipt(r, other.publicKey)).toBe(false);
});
