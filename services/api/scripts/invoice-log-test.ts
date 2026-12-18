/** Offline: real service and routes with a stub Fiber node. Unpaid invoices, last-day retry, receipt log, pending refunds. */
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ccc, testnetClient, verifyReceiptLog } from "@titlo/ckb";
import { sha256, unmaskPreimage, verifyLink, nonceFromDescription, type Hex32 } from "@titlo/core";
import { FiberRpcError } from "@titlo/fiber";
import { Store } from "../src/store.js";
import { TitloService } from "../src/service.js";
import { buildServer } from "../src/server.js";
import { Audit } from "../src/audit.js";
const inv = new Map<string, { status: string; pre?: string; d: string }>(); const pays = new Map<string, string>();
const rpcErr = (m: string) => Object.assign(Object.create(FiberRpcError.prototype), { message: m, rpcMessage: m, method: "stub" });
const fiber = {
  newInvoice: async (p: { payment_preimage?: Hex32; payment_hash?: Hex32; description: string }) => {
    const h = p.payment_hash ?? (await sha256(p.payment_preimage!));
    if (inv.has(h)) throw rpcErr("invoice already exists");
    inv.set(h, { status: "Open", pre: p.payment_preimage, d: p.description });
    return { invoice_address: "fibt1" + h, invoice: { data: { payment_hash: h } } };
  },
  getInvoice: async (h: string) => ({ status: inv.get(h)!.status }),
  cancelInvoice: async (h: string) => { const i = inv.get(h)!; if (i.status !== "Open" && !(i.status === "Received" && !i.pre)) throw rpcErr(`cannot cancel ${i.status}`); i.status = "Cancelled"; return { status: "Cancelled" }; },
  settleInvoice: async (h: string) => { inv.get(h)!.status = "Paid"; },
  sendPayment: async () => { const h = "0x" + randomBytes(32).toString("hex"); pays.set(h, "Failed"); return { payment_hash: h, status: "Success" }; },
  getPayment: async (h: string) => ({ status: pays.get(h) }),
};
const store = new Store(join(tmpdir(), `titlo-inv-${randomBytes(4).toString("hex")}.json`), randomBytes(32));
const signer = new ccc.SignerCkbPrivateKey(testnetClient(), "0x" + "01".repeat(32));
const svc = new TitloService(store, fiber as never, signer);
const L = "l".repeat(32), caps = { rebatePerCall: 10n ** 12n, rebatePerDay: 10n ** 12n, holdActionsPerDay: 99 };
const app = buildServer(svc, { buyer: "b".repeat(32) }, new Audit(join(tmpdir(), `titlo-aud-${randomBytes(4).toString("hex")}`), [{ id: "l", token: L, caps }]), {} as never);
app.log.level = "silent";
let bad = 0; const check = (n: string, ok: boolean, x: unknown = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${n}`, x); if (!ok) bad++; };
const made = await svc.createAgreement({ assetType: "solar", assetDescription: "t", n: 4, unitPrice: 100n, cashPrice: 350n, hpPrice: 500n, deposit: 100n, coolingOffDays: 0 } as never);
const a = Object.assign(store.get(made.id)!, {});
const token = made.buyerToken;
const call = async (method: "GET" | "POST", u: string, payload?: object) => { const r = await app.inject({ method, url: `/api/v1/agreements/${a.id}${u}`, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) }); return { s: r.statusCode, j: r.json() }; };
const order = async (units = 1, extra = {}) => call("POST", "/invoices", { units, ...extra });
const i1 = (await order()).j, i2 = (await order()).j;
check("unpaid 1-day invoice replaced by another 1-day invoice", i1.units === 1 && i2.units === 1 && i1.payment_hash !== i2.payment_hash && inv.get(i1.payment_hash)!.status === "Cancelled");
check("nonce travels in the invoice description", nonceFromDescription(inv.get(i2.payment_hash)!.d) === i2.nonce);
let leak = 0; for (let j = 0; j <= 4; j++) for (const v of [i2.payment_hash, await unmaskPreimage(i2.payment_hash, a.id, i2.nonce)]) if (await verifyLink(v, j, a.x0, { n: 4 })) leak++;
check("unpaid invoice reveals nothing", leak === 0);
const settle = async (i: { payment_hash: string; nonce: Hex32; link_index: number }) => { inv.get(i.payment_hash)!.status = "Paid"; await svc.tick(); return verifyLink(await unmaskPreimage(inv.get(i.payment_hash)!.pre as Hex32, a.id, i.nonce), i.link_index, a.x0, { n: 4 }); };
inv.get(i2.payment_hash)!.status = "Received"; await svc.tick();
check("no second invoice while a payment is settling", (await order()).s === 409);
check("payer unmasks a valid link", await settle(i2));
check("2-day payment", await settle((await order(2)).j));
const late = (await order()).j; inv.get(late.payment_hash)!.status = "Expired"; await svc.tick();
const st = (await call("GET", "/status")).j; check("last day still payable after an expired invoice", st.min_units_next_invoice === 1 && st.units_credited === 3);
const h = (await order(1, { kind: "hold", hold_seconds: 3600 })).j; inv.get(h.payment_hash)!.status = "Received"; await svc.tick(); await svc.cancelHold(a.id, 4);
await svc.sendRebate(a.id, 50n, "t").catch(() => { a.buyerPubkey = "02" + "11".repeat(32); });
await svc.sendRebate(a.id, 50n, "goodwill");
const [last] = [(await order()).j]; check("last day paid, agreement complete", (await settle(last)) && (await call("GET", "/status")).j.completed === true);
a.refunds.push({ kind: "keysend", paymentHash: ("0x" + "cd".repeat(32)) as Hex32, amount: "100", reason: "x", status: "Inflight", at: new Date().toISOString(), units: 1 }); pays.set("0x" + "cd".repeat(32), "Inflight");
check("travelling refund shows as recovery pending and is not debited", (await call("GET", "/status")).j.recovery_pending === "100" && svc.unitsCredited(a) === 4);
pays.set("0x" + "cd".repeat(32), "Success"); await svc.tick();
const s2 = (await call("GET", "/status")).j; check("confirmed refund is debited once", s2.recovery_pending === "0" && s2.units_credited === 3);
const r = (await call("GET", "/receipts")).j; await Promise.all([svc.syncLog(a), svc.syncLog(a), svc.tick()]);
const v = await verifyReceiptLog(r.log, a.lenderCkbPubkey, a.id, r.log_head);
check("signed log verifies, no duplicates, units match the ledger", v.ok && v.units === 3 && a.log!.length === r.log.length, r.log.map((e: { type: string }) => e.type).join(","));
check("log needs a key", (await app.inject({ url: `/api/v1/agreements/${a.id}/receipts` })).statusCode === 401);
const b = store.get((await svc.createAgreement({ assetType: "solar", assetDescription: "t2", n: 4, unitPrice: 100n, cashPrice: 350n, hpPrice: 500n, deposit: 100n, coolingOffDays: 0 } as never)).id)!;
b.tenders.push({ id: "t1", amount: "100000", method: "cash", at: new Date().toISOString(), recordHash: ("0x" + "00".repeat(32)) as Hex32 });
const sb = svc.status(b.id); check("a claimed refused payment does not make the buyer Protected", sb.protected === false && sb.tendered === "100000");
process.exit(bad ? 1 : 0);
