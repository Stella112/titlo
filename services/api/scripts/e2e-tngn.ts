/**
 * Phase 9b: a Titlo agreement priced in tNGN (testnet xUDT), end to end on testnet.
 * accept -> title Spore + tNGN deposit cell under titlo-lock -> 2 instalments in tNGN over Fiber (buyer-test -> hub -> lender)
 * -> hold cancelled (tNGN refunded) -> lender rebate by tNGN keysend -> final instalment -> title + tNGN deposit released to buyer.
 * Env: API_URL, API_BEARER_LENDER, BUYER_RPC_URL, TNGN_FILE.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { FiberClient, channelStateName } from "@titlo/fiber";
import { ccc, testnetClient, EXPLORER, fmtTngn, tngnBalance } from "@titlo/ckb";
import { findSpore } from "@ckb-ccc/spore";
import { unmaskPreimage, type Hex32 } from "@titlo/core";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!;
const KEYFILE = "/opt/titlo/secrets/test-buyer-ckb.key";
const T = JSON.parse(readFileSync(process.env.TNGN_FILE ?? "/opt/titlo/data/tngn.json", "utf8")).script as { code_hash: string; hash_type: string; args: string };
const tType = ccc.Script.from({ codeHash: T.code_hash, hashType: T.hash_type as ccc.HashTypeLike, args: T.args });
const NAIRA = 100n; // base units per tNGN
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown) {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw Object.assign(new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`), { status: r.status, body: j }); return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 600_000, every = 3000): Promise<T> {
  const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(every); }
}

const client = testnetClient();
if (!existsSync(KEYFILE)) writeFileSync(KEYFILE, "0x" + randomBytes(32).toString("hex"), { mode: 0o600 });
const buyerKey = new ccc.SignerCkbPrivateKey(client, readFileSync(KEYFILE, "utf8").trim());
const buyerAddr = await buyerKey.getRecommendedAddress();
const buyerLock = (await buyerKey.getRecommendedAddressObj()).script;
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const me = await fiber.nodeInfo();
const isT = (c: any) => c.funding_udt_type_script?.args?.toLowerCase() === T.args.toLowerCase() && channelStateName(c.state) === "ChannelReady";
const tChan = async () => { const c = ((await fiber.listChannels({})).channels as any[]).find(isT); return { local: BigInt(c.local_balance), offered: BigInt(c.offered_tlc_balance) }; };
const payInv = async (invoice: string) => fiber.sendPayment({ invoice, timeout: "0x78", max_fee_amount: `0x${(5n * NAIRA).toString(16)}` });
const settled = (h: string, ms = 240_000) => until("payment final", async () => { const x = await fiber.getPayment(h as any); return x.status === "Success" || x.status === "Failed" ? x : null; }, ms, 1500);

// 4 daily instalments of 500 tNGN, deposit 1,000 tNGN, HP 3,000 tNGN (cash 2,500 tNGN)
const ag = await api("POST", "/agreements", L, {
  asset_type: "bike", asset_description: "Test e-bike priced in tNGN (testnet)", n: 4, currency: "tNGN", cooling_off_days: 0,
  unit_price: String(500n * NAIRA), cash_price: String(2_500n * NAIRA), hp_price: String(3_000n * NAIRA), deposit: String(1_000n * NAIRA),
  buyer_pubkey: me.pubkey,
});
const tok = ag.buyer_token as string;
log(`agreement ${ag.id} currency=${ag.currency}`);
const { message } = await api("GET", `/agreements/${ag.id}/acceptance-message`);
check("acceptance text names tNGN", message.includes("tNGN"), JSON.stringify(message.slice(0, 120)));
const sig = await buyerKey.signMessage(message);
const acc = await api("POST", `/agreements/${ag.id}/accept`, tok, { address: buyerAddr, signature: sig.signature, identity: sig.identity, sign_type: sig.signType });
log(`accepted; agreement tx ${EXPLORER}${acc.agreement_tx}`);

const title = await until("title minted", async () => (await api("GET", `/agreements/${ag.id}/onchain`)).title, 600_000, 5000);
const mintTx = await client.getTransaction(title.mint_tx);
const dep = mintTx!.transaction.outputs[0]!;
const depAmt = ccc.numLeFromBytes(ccc.bytesFrom(mintTx!.transaction.outputsData[0]!).slice(0, 16));
check("title minted; deposit cell is a tNGN xUDT cell under titlo-lock", !!dep.type?.eq(tType) && depAmt === 1_000n * NAIRA && title.held_by === "titlo-lock",
  `mint ${EXPLORER}${title.mint_tx} deposit ${fmtTngn(depAmt)} in ${Number(dep.capacity) / 1e8} CKB cell`);

// 2 instalments in tNGN
const c0 = await tChan();
const inv2 = await api("POST", `/agreements/${ag.id}/invoices`, tok, { units: 2 });
const p2 = await settled((await payInv(inv2.invoice)).payment_hash);
const st2 = await until("api sees 2 units", async () => { const s = await api("GET", `/agreements/${ag.id}/status`); return s.units_paid === 2 ? s : null; });
const c1 = await tChan();
check("2 instalments paid in tNGN via hub; status currency tNGN", p2.status === "Success" && st2.currency === "tNGN" && st2.label === "tNGN (testnet)" && c0.local - c1.local >= 1_000n * NAIRA,
  `payment_hash ${p2.payment_hash} total_paid ${fmtTngn(st2.total_paid)} channel ${fmtTngn(c0.local)} -> ${fmtTngn(c1.local)}`);
const v = await api("POST", "/verify", undefined, { agreement_id: ag.id, link: await unmaskPreimage(p2.payment_preimage as Hex32, ag.id, inv2.nonce), j: 2 });
check("receipt verifies against x0 (j=2)", v.valid === true);

// hold -> cancel -> tNGN refunded
const hold = await api("POST", `/agreements/${ag.id}/invoices`, tok, { kind: "hold", hold_seconds: 3600 });
const ph = await payInv(hold.invoice);
await until("hold received", async () => (await api("GET", `/agreements/${ag.id}/status`)).holds_pending.length === 1, 120_000, 1500);
const cc = await api("POST", `/agreements/${ag.id}/holds/${hold.link_index}/cancel`, L);
const pf = await settled(ph.payment_hash);
const c2 = await until("tNGN balance restored", async () => { const b = await tChan(); return b.offered <= c1.offered ? b : null; }, 120_000, 1500); // other agreements may have holds open
check("hold cancelled -> buyer's tNGN payment Failed, balance restored", cc.state === "Cancelled" && pf.status === "Failed" && c2.local === c1.local, `${fmtTngn(c1.local)} -> ${fmtTngn(c2.local)}`);

// lender rebate: 10 tNGN by keysend over the tNGN channels
const rb = await api("POST", `/agreements/${ag.id}/rebates`, L, { amount: String(10n * NAIRA), reason: "downtime rebate (tNGN test)" });
const c3 = await until("rebate arrived", async () => { const b = await tChan(); return b.local > c2.local ? b : null; }, 120_000, 1500);
check("rebate keysend in tNGN reached buyer", c3.local - c2.local === 10n * NAIRA, `${JSON.stringify(rb).slice(0, 140)} +${fmtTngn(c3.local - c2.local)}`);

// final instalment (burnt hold hash -> 2 links) -> title + tNGN deposit released
const st3 = await api("GET", `/agreements/${ag.id}/status`);
const rest = 4 - st3.units_credited; // a cancelled hold burns nothing now, so every unpaid day is still to pay
const invF = await api("POST", `/agreements/${ag.id}/invoices`, tok, { units: rest });
const pF = await settled((await payInv(invF.invoice)).payment_hash);
check(`final ${rest} instalment links paid in tNGN`, pF.status === "Success");
const rel = await until("title released", async () => { const t = (await api("GET", `/agreements/${ag.id}/onchain`)).title; return t?.release_tx ? t : null; }, 900_000, 5000);
log(`RELEASE ${EXPLORER}${rel.release_tx}`);
const s = await findSpore(client, rel.spore_id);
check("title Spore owned by buyer's lock", !!s && s.cell.cellOutput.lock.eq(buyerLock));
const rtx = await client.getTransaction(rel.release_tx);
const out = rtx!.transaction.outputs.findIndex((o) => !!o.type?.eq(tType));
const relAmt = out >= 0 ? ccc.numLeFromBytes(ccc.bytesFrom(rtx!.transaction.outputsData[out]!).slice(0, 16)) : -1n;
check("tNGN deposit released to buyer's lock (type + amount kept)", out >= 0 && rtx!.transaction.outputs[out]!.lock.eq(buyerLock) && relAmt === 1_000n * NAIRA, fmtTngn(relAmt < 0n ? 0n : relAmt));
log(`buyer lock tNGN balance on CKB: ${fmtTngn(await tngnBalance(client, buyerLock, tType))}`);
const fin = await api("GET", `/agreements/${ag.id}/status`);
check("status completed", fin.completed === true && fin.units_paid === 4);
console.log(fail === 0 ? "tNGN AGREEMENT FLOW: PASS" : `tNGN AGREEMENT FLOW: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
