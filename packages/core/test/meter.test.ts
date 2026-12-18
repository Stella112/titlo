import { expect, test } from "vitest";
import { linkAt, meterLink, verifyMeterLink, verifyLink, type Hex32 } from "../src";
const h = (b: string) => ("0x" + b.repeat(32)) as Hex32;
const S = h("11"), SID = h("22");
test("released units check against the root, in one step or several", async () => {
  const root = await meterLink(S, SID, 20, 0), y5 = await meterLink(S, SID, 20, 5), y20 = await meterLink(S, SID, 20, 20);
  expect(await verifyMeterLink(SID, y5, 5, root)).toBe(true);
  expect(await verifyMeterLink(SID, y20, 20, y5, 5)).toBe(true);
});
test("a wrong count, another session, a replay and a made-up link fail", async () => {
  const root = await meterLink(S, SID, 20, 0), y5 = await meterLink(S, SID, 20, 5);
  expect(await verifyMeterLink(SID, y5, 6, root)).toBe(false);
  expect(await verifyMeterLink(h("33"), y5, 5, root)).toBe(false);
  expect(await verifyMeterLink(SID, y5, 5, y5, 5)).toBe(false);
  expect(await verifyMeterLink(SID, h("44"), 5, root)).toBe(false);
  expect(await verifyMeterLink(SID, "junk", 5, root)).toBe(false);
});
test("the secret itself is never a released link", async () => { expect(await meterLink(S, SID, 20, 20)).not.toBe(S); });
test("usage and repayment chains are independent", async () => {
  const x0 = await linkAt(S, SID, 20, 0, 2), y5 = await meterLink(S, SID, 20, 5);
  expect(await verifyLink(y5, 5, x0, { n: 20, version: 2 })).toBe(false);
});
