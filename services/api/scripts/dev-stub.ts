/** Local UI testing only: the real service and routes on 127.0.0.1:8840 with a stand-in Fiber node, throwaway keys and a temp store. No chain, no money. */
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ccc, testnetClient } from "@titlo/ckb";
import { sha256, type Hex32 } from "@titlo/core";
import { ContractAuditor } from "../src/ai.js";
import { Audit } from "../src/audit.js";
import { demoLimitsFromEnv } from "../src/demo.js";
import { buildServer } from "../src/server.js";
import { TitloService } from "../src/service.js";
import { Store } from "../src/store.js";
const inv = new Map<string, string>();
const fiber = {
  newInvoice: async (p: { payment_preimage?: Hex32; payment_hash?: Hex32 }) => { const h = p.payment_hash ?? (await sha256(p.payment_preimage!)); inv.set(h, "Open"); return { invoice_address: `fibt1stub${h.slice(2)}`, invoice: { data: { payment_hash: h } } }; },
  getInvoice: async (h: string) => ({ status: inv.get(h) }), cancelInvoice: async (h: string) => { inv.set(h, "Cancelled"); return { status: "Cancelled" }; },
  settleInvoice: async (h: string) => { inv.set(h, "Paid"); }, sendPayment: async () => ({ payment_hash: "0x" + randomBytes(32).toString("hex"), status: "Inflight" }), getPayment: async () => ({ status: "Inflight" }),
};
const t = join(tmpdir(), `titlo-dev-${randomBytes(4).toString("hex")}`);
const store = new Store(`${t}.json`, randomBytes(32));
const svc = new TitloService(store, fiber as never, new ccc.SignerCkbPrivateKey(testnetClient(), "0x" + "01".repeat(32)));
svc.tngn = { code_hash: ("0x" + "25".repeat(32)) as Hex32, hash_type: "type", args: "0x92" };
svc.agent = { sendPayment: async (p: { invoice: string }) => { inv.set("0x" + p.invoice.slice(9), "Paid"); return { status: "Success" }; } } as never;
// No AI key on this machine: a stand-in that words nothing but a fixed line, so the screens can be checked.
const standInAi = (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: "Stand-in text for local testing. The real AI answers on the server." }) } }] }))) as unknown as typeof fetch;
svc.demoLimits = demoLimitsFromEnv({}); (svc as any).ckb.getBalance = async () => 10n ** 13n; (svc as any).chainWrite = async () => ({ txHash: "0x" + "00".repeat(32) });
const LENDER = "local-dev-lender-key";
const app = buildServer(svc, { buyer: "b".repeat(40) }, new Audit(`${t}.jsonl`, [{ id: "dev", token: LENDER, caps: { rebatePerCall: 10n ** 12n, rebatePerDay: 10n ** 12n, holdActionsPerDay: 99 } }]), {} as never, new ContractAuditor(process.env.FORTYTWO_API_KEY ?? "stand-in", undefined, process.env.FORTYTWO_API_KEY ? undefined : standInAi));
app.log.level = "warn";
const out: Record<string, string> = {};
for (const [name, asset, days, cool, pay] of [["bike", "bike", 7, 0, 3], ["solar", "solar", 7, 0, 3], ["held", "bike", 30, 7, 2]] as const) {
  const m = await svc.createAgreement({ assetType: asset, assetDescription: `Local ${name} sample (testnet)`, n: days, currency: "tNGN", coolingOffDays: cool, unitPrice: 10_000n, cashPrice: 9_000n * BigInt(days), hpPrice: 10_000n * BigInt(days) + 10_000n, deposit: 10_000n } as never);
  const a = store.get(m.id)!; a.acceptance = { address: "ckt1-local", message: "", signature: "", identity: "", signType: "local", at: new Date(Date.now() - 2 * 86_400_000 * (cool ? 1 : 2)).toISOString() }; a.buyerPubkey = "02" + "11".repeat(32);
  const i = await svc.requestInvoice(a.id, pay, "normal"); inv.set(i.payment_hash, cool ? "Received" : "Paid"); await svc.tick();
  out[name] = `/a/${a.id}#k=${m.buyerToken}`;
}
// Demos made from the home page are accepted at once here, unless REAL_ACCEPT is set (then sign with the local stand-in key).
if (!process.env.REAL_ACCEPT) setInterval(() => { for (const a of store.all()) if (a.demo && !a.acceptance) { a.acceptance = { address: "ckt1-local", message: "", signature: "", identity: "", signType: "local", at: new Date(Date.now() - 2 * 86_400_000).toISOString() }; a.buyerPubkey = "02" + "11".repeat(32); } void svc.tick(); }, 2000);
await app.listen({ port: 8840, host: "127.0.0.1" });
console.log(JSON.stringify({ ready: true, ...out }));
