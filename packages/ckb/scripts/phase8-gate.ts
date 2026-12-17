/**
 * Phase 8 gate (CKB + Fiber testnet): title Spore + deposit locked by titlo-lock are released to the buyer
 * by the final Fiber receipt x_N; tampered releases are rejected by the chain.
 * Env: CKB_LENDER_PRIVKEY, API_BEARER_LENDER, API_BEARER_BUYER (from /opt/titlo/secrets), BUYER_RPC_URL.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient, deployLock, mintTitle, buildRelease, releaseTitle, titloLockArgs, titloLockScript, relativeBlocks, EXPLORER, type LockDeployment } from "../src/index";
import { findSpore } from "@ckb-ccc/spore";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!, B = process.env.API_BEARER_BUYER!;
const DEPLOY_FILE = process.env.TITLO_LOCK_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-deployment.json";
const CKB = 100_000_000n;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
async function api(m: string, p: string, tok?: string, body?: unknown) {
  const r = await fetch(API + p, { method: m, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json(); if (!r.ok) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`); return j;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const client = testnetClient();
const lender = new ccc.SignerCkbPrivateKey(client, process.env.CKB_LENDER_PRIVKEY!);
const lenderLock = (await lender.getRecommendedAddressObj()).script;
const fiber = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247");
const me = await fiber.nodeInfo();
const fl = me.default_funding_lock_script;
const buyerLock = ccc.Script.from({ codeHash: fl.code_hash, hashType: fl.hash_type as ccc.HashTypeLike, args: fl.args });
log(`lender balance ${(await client.getBalance([lenderLock])) / CKB} CKB; buyer lock (buyer-test node funding lock) ${buyerLock.hash()}`);

// 1. deploy titlo-lock (once)
let dep: LockDeployment;
if (existsSync(DEPLOY_FILE)) dep = JSON.parse(readFileSync(DEPLOY_FILE, "utf8"));
else {
  const bin = readFileSync(new URL("../assets/titlo-lock.bin", import.meta.url));
  log(`deploying titlo-lock (${bin.length} bytes, sha256 ${createHash("sha256").update(bin).digest("hex").slice(0, 16)}…)`);
  dep = await deployLock(lender, bin);
  writeFileSync(DEPLOY_FILE, JSON.stringify(dep, null, 2));
}
log(`titlo-lock code cell ${EXPLORER}${dep.txHash} code_hash ${dep.codeHash} (data2)`);

// 2. agreement N=3 (deposit 200 CKB: the deposit cell must cover its own occupied capacity)
const ag = await api("POST", "/agreements", L, {
  asset_type: "bike", asset_description: "Test motorbike (Phase 8 title release, testnet)", n: 3,
  unit_price: String(CKB), cash_price: String(200n * CKB), hp_price: String(203n * CKB), deposit: String(200n * CKB),
  buyer_pubkey: me.pubkey, buyer_lock_hash: buyerLock.hash(),
});
log(`agreement ${ag.id} x0 ${ag.x0}`);

// 3. mint title Spore + deposit cell under titlo-lock (lender pays)
const lock = titloLockScript(dep, titloLockArgs({ x0: ag.x0, n: 3, buyerLockHash: buyerLock.hash(), lenderLockHash: lenderLock.hash(), timeoutSince: relativeBlocks(259_200n) }));
// the API writes the agreement cell with the same lender key: wait for it, then mint (retry on a stale-cell race)
for (let i = 0; i < 60 && !(await api("GET", `/agreements/${ag.id}/onchain`)).agreement_tx; i++) await sleep(3000);
await sleep(8000);
let minted: Awaited<ReturnType<typeof mintTitle>> | undefined;
for (let i = 1; !minted; i++) {
  try { minted = await mintTitle(lender, { lock, depositShannons: 200n * CKB, content: { titlo: "title", v: 1, network: "testnet", agreement_id: ag.id, asset_type: "bike", asset: "Test motorbike (testnet)", n: 3 } }); }
  catch (e) { if (i >= 4 || !String((e as Error).message).includes("Resolve")) throw e; log(`mint retry ${i}: ${String((e as Error).message).slice(0, 80)}`); await sleep(10000); }
}
log(`minted title spore ${minted.sporeId} + deposit, tx ${EXPLORER}${minted.txHash}`);
const before = await findSpore(client, minted.sporeId);
check("spore locked by titlo-lock after mint", !!before && before.cell.cellOutput.lock.eq(lock));

// 4. buyer pays all 3 instalments over Fiber; receipt x_3 = payment_preimage
const inv = await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 3 });
const p = await fiber.sendPayment({ invoice: inv.invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
let paid: any;
for (let i = 0; i < 120; i++) { paid = await fiber.getPayment(p.payment_hash); if (paid.status === "Success" || paid.status === "Failed") break; await sleep(2000); }
check("final Fiber payment Success", paid.status === "Success", `payment_hash ${p.payment_hash}`);
const xN: string = paid.payment_preimage;
log(`buyer receipt x_3 (final) ${xN}`);

// 5. tamper attempts must be rejected by the chain
const reject = async (label: string, link: string, to: ccc.Script, want: string) => {
  try {
    const tx = await buildRelease(client, { deployment: dep, sporeId: minted.sporeId, depositOutPoint: minted.depositOutPoint, link, to });
    await client.sendTransaction(tx);
    check(label, false, "ACCEPTED (unexpected)");
  } catch (e) { const m = String((e as Error).message); check(label, m.includes(want), `-> ${m.replace(/\s+/g, " ").slice(0, 220)}`); }
};
const x2 = "0x" + createHash("sha256").update(Buffer.from(xN.slice(2), "hex")).digest("hex");
await reject("tamper: release with x_2 (one link short) rejected", x2, buyerLock, "12");
await reject("tamper: release with x_3 but outputs to lender rejected", xN, lenderLock, "13");

// 6. real release with x_N -> buyer
const rel = await releaseTitle(client, { deployment: dep, sporeId: minted.sporeId, depositOutPoint: minted.depositOutPoint, link: xN, to: buyerLock });
log(`RELEASE tx ${EXPLORER}${rel.txHash}`);
const after = await findSpore(client, minted.sporeId);
check("title spore now owned by buyer lock", !!after && after.cell.cellOutput.lock.eq(buyerLock));
const relTx = await client.getTransaction(rel.txHash);
const depOut = relTx!.transaction.outputs[1]!;
check("deposit output to buyer lock", depOut.lock.eq(buyerLock), `capacity ${Number(depOut.capacity) / 1e8} CKB`);
console.log(fail === 0 ? "PHASE 8 GATE: PASS" : `PHASE 8 GATE: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
