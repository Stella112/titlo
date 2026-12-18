/**
 * Phase 8 product flow (testnet): accept -> API mints title Spore + deposit under titlo-lock ->
 * buyer pays all N instalments over Fiber -> API releases title + deposit to the buyer's lock.
 * The buyer signs acceptance with a testnet secp256k1 key (same verifyMessage path as JoyID).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient, EXPLORER, verifyCompletion } from "@titlo/ckb";
import { findSpore } from "@ckb-ccc/spore";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!;
const KEYFILE = "/opt/titlo/secrets/test-buyer-ckb.key";
const CKB = 100_000_000n;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown) {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw Object.assign(new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`), { status: r.status, body: j }); return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 600_000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(5000); }
}

const client = testnetClient();
if (!existsSync(KEYFILE)) writeFileSync(KEYFILE, "0x" + randomBytes(32).toString("hex"), { mode: 0o600 });
const buyerKey = new ccc.SignerCkbPrivateKey(client, readFileSync(KEYFILE, "utf8").trim());
const buyerAddr = await buyerKey.getRecommendedAddress();
const buyerLock = (await buyerKey.getRecommendedAddressObj()).script;
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);

const ag = await api("POST", "/agreements", L, {
  asset_type: "bike", asset_description: "Test motorbike (title flow, testnet)", n: 2, cooling_off_days: 0,
  unit_price: String(CKB), cash_price: String(2n * CKB), hp_price: String(3n * CKB), deposit: String(CKB),
});
const tok = ag.buyer_token as string;
log(`agreement ${ag.id}`);
const { message } = await api("GET", `/agreements/${ag.id}/acceptance-message`);
const sig = await buyerKey.signMessage(message);
const acc = await api("POST", `/agreements/${ag.id}/accept`, tok, { address: buyerAddr, signature: sig.signature, identity: sig.identity, sign_type: sig.signType });
log(`accepted; agreement tx ${EXPLORER}${acc.agreement_tx}`);

const title = await until("title minted", async () => (await api("GET", `/agreements/${ag.id}/onchain`)).title);
log(`title spore ${title.spore_id} minted ${EXPLORER}${title.mint_tx}; deposit ${Number(title.deposit_shannons) / 1e8} CKB`);
check("title held by titlo-lock before completion", title.held_by === "titlo-lock");

// wrong link on the public release route is refused before reaching the chain
let code = 0; try { await api("POST", `/agreements/${ag.id}/release`, undefined, { link: "0x" + "11".repeat(32) }); } catch (e: any) { code = e.status; }
check("public release with a wrong receipt refused", code === 400);
// not completed: no release without a link
code = 0; try { await api("POST", `/agreements/${ag.id}/release`); } catch (e: any) { code = e.status; }
check("release before completion refused", code === 400);

for (const units of [1, 1]) {
  const inv = await api("POST", `/agreements/${ag.id}/invoices`, tok, { units });
  const p = await fiber.sendPayment({ invoice: inv.invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
  const r = await until("payment", async () => { const x = await fiber.getPayment(p.payment_hash); return x.status === "Success" || x.status === "Failed" ? x : null; }, 240_000);
  check(`instalment paid (${units} unit)`, r.status === "Success", `preimage ${r.payment_preimage}`);
}
const released = await until("title released", async () => { const t = (await api("GET", `/agreements/${ag.id}/onchain`)).title; return t?.release_tx ? t : null; });
log(`RELEASE ${EXPLORER}${released.release_tx}`);
const s = await findSpore(client, released.spore_id);
check("spore owned by buyer's lock on CKB", !!s && s.cell.cellOutput.lock.eq(buyerLock));
const tx = await client.getTransaction(released.release_tx);
check("deposit output to buyer's lock", !!tx && tx.transaction.outputs.slice(0, 2).every((o) => o.lock.eq(buyerLock)), `outputs ${tx!.transaction.outputs.map((o) => Number(o.capacity) / 1e8).join(" + ")} CKB`);
const st = await api("GET", `/agreements/${ag.id}/status`);
check("status completed", st.units_paid === 2);
check("new titles use lock v3 (no lender reclaim)", released.lock_version === 3);
const done = (await api("GET", `/agreements/${ag.id}/credential`, tok)).completion;
check("lender-signed completion authorisation issued", (await verifyCompletion(done, ag.lenderCkbPubkey, ag.id)).ok);
console.log(fail === 0 ? "TITLE FLOW: PASS" : `TITLE FLOW: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
