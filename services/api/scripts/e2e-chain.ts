/**
 * Phase 4 gate: Titlo records on CKB testnet, read back by the verifier from chain.
 * Writes agreement, protected, anchor, tender and return cells via the API, then verifies
 * using only chain data (independent reader + POST /verify/chain), including tamper cases.
 */
import { unmaskPreimage, type Hex32 } from "@titlo/core";
import { FiberClient, channelStateName } from "@titlo/fiber";
import { ccc, readRecord, testnetClient, EXPLORER } from "@titlo/ckb";

const API = process.env.API_URL ?? "http://127.0.0.1:8840/api/v1";
const L = process.env.API_BEARER_LENDER!;
const B = process.env.API_BEARER_BUYER!;
const buyer = new FiberClient(process.env.BUYER_RPC_URL ?? "http://127.0.0.1:8247", undefined, process.env.BUYER_RPC_TOKEN);
const CKB = 100_000_000n;
const t = () => new Date().toISOString().slice(11, 19);
const log = (...a: unknown[]) => console.log(t(), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label: string, ok: boolean, extra = "") => { if (!ok) failures++; log(`${ok ? "PASS" : "FAIL"} ${label}${extra ? " " + extra : ""}`); };
async function api(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json();
  if (!r.ok) throw Object.assign(new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(j)}`), { status: r.status, body: j });
  return j;
}
async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, ms = 240_000): Promise<T> {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`); await sleep(2000); }
}

const me = await buyer.nodeInfo();
const l = me.default_funding_lock_script;
const buyerLockHash = ccc.Script.from({ codeHash: l.code_hash, hashType: l.hash_type as ccc.HashTypeLike, args: l.args }).hash();

// 1. agreement cell (N=4, unit 1 CKB, deposit 1 CKB, HP 5 CKB, threshold 1/2 -> protected at j=2)
const ag = await api("POST", "/agreements", L, {
  asset_type: "solar", asset_description: "Test solar kit (testnet demo)", n: 4, cooling_off_days: 0, // paid at once, not held
  unit_price: String(CKB), cash_price: String(4n * CKB), hp_price: String(5n * CKB), deposit: String(CKB),
  buyer_pubkey: me.pubkey, buyer_lock_hash: buyerLockHash,
});
const agTx = (await api("GET", `/agreements/${ag.id}/onchain`)).agreement_tx;
log(`agreement ${ag.id} tx=${agTx}`);

// 2. buyer pays 2 units over Fiber -> crosses 1/2 -> protected cell
const inv = await api("POST", `/agreements/${ag.id}/invoices`, B, { units: 2 });
const p = await buyer.sendPayment({ invoice: inv.invoice, timeout: "0x78", max_fee_amount: `0x${(CKB / 10n).toString(16)}` });
const paid = await until("payment success", async () => { const x = await buyer.getPayment(p.payment_hash); return x.status === "Success" ? x : null; });
const receipt = await unmaskPreimage(paid.payment_preimage as Hex32, ag.id, inv.nonce);
log(`paid 2 units payment_hash=${p.payment_hash} buyer receipt x_2=${receipt}`);
const protTx = await until("protected tx", async () => (await api("GET", `/agreements/${ag.id}/onchain`)).protected_tx);

// 3. anchor, tender, return cells
const anchor = await api("POST", `/agreements/${ag.id}/anchor`, L);
const tender = await api("POST", `/agreements/${ag.id}/attempts`, B, { amount: String(CKB), method: "cash", note: "Agent refused cash instalment (test)" });
const ret = await api("POST", `/agreements/${ag.id}/returns`, B, { reason: "faulty_product", refund_units: 0 });
const txs = { agreement: agTx, protected: protTx, anchor: anchor.txHash, tender: tender.txHash, return: ret.txHash };
for (const [k, h] of Object.entries(txs)) log(`tx ${k.padEnd(9)} ${EXPLORER}${h}`);

// 4. independent reader: fetch each tx from CKB testnet RPC, decode, check lender signature
const client = testnetClient();
const lenderPubkey = (await readRecord(client, agTx))!.record.lender_sig.identity;
for (const [k, h] of Object.entries(txs)) {
  const r = await readRecord(client, h!, lenderPubkey);
  check(`chain read ${k}: kind=${r?.kind} status=${r?.status} block=${r?.blockNumber} lender_sig_valid=${r?.sigValid}`,
    !!r && r.kind === k && r.status === "committed" && r.sigValid && (r.record as any).agreement_id === ag.id);
}

// 5. verifier on chain data only
const salt = (await api("GET", `/agreements/${ag.id}`, B)).onchain.protectedSalt;
const v = await api("POST", "/verify/chain", undefined, { agreement_tx: agTx, link: receipt, j: 2, anchors: [{ tx: anchor.txHash, salt: anchor.salt }], protected_tx: protTx, protected_salt: salt });
check("verifier: real receipt x_2 proven against on-chain x0, lender sig valid, Protected by receipt",
  v.lender_sig_valid && v.receipt_valid && v.units_proven === 2 && v.protected_by_receipt === true, `total_paid_proven=${v.total_paid_proven} hp=${v.hp_price} threshold=${v.threshold}`);
check("verifier: anchor commitment SHA256(x_2||salt) matches on-chain anchor", v.anchors[0]?.commitment_matches === true && v.anchors[0]?.sig_valid);
check("verifier: Protected record matches the receipt only with the buyer's salt; its signed statement stands alone", v.protected_record?.link_valid === true && v.protected_record?.statement_valid === true && v.protected_record?.units_credited === 2);
const raw = JSON.stringify((await readRecord(client, protTx, lenderPubkey))!.record);
check("Protected record on CKB does not contain the receipt or the salt", !raw.includes(receipt.slice(2)) && !raw.includes(salt.slice(2)) && raw.includes("commitment"));
const noSalt = await api("POST", "/verify/chain", undefined, { agreement_tx: agTx, link: receipt, j: 2, protected_tx: protTx });
check("without the salt nobody can tie the record to a receipt", noSalt.protected_record?.link_valid === false && noSalt.protected_record?.statement_valid === true);

// 6. tamper cases
const vj = await api("POST", "/verify/chain", undefined, { agreement_tx: agTx, link: receipt, j: 3 });
check("tamper: same receipt claimed as j=3 -> rejected", vj.receipt_valid === false && vj.units_proven === 0);
const fake = "0x" + "ab".repeat(32);
const vf = await api("POST", "/verify/chain", undefined, { agreement_tx: agTx, link: fake, j: 2 });
check("tamper: forged link -> rejected", vf.receipt_valid === false);
const vs = await api("POST", "/verify/chain", undefined, { agreement_tx: agTx, link: receipt, j: 2, anchors: [{ tx: anchor.txHash, salt: "0x" + "00".repeat(32) }] });
check("tamper: wrong anchor salt -> commitment mismatch", vs.receipt_valid === true && vs.anchors[0].commitment_matches === false);
let notAg = 0;
try { await api("POST", "/verify/chain", undefined, { agreement_tx: tender.txHash, link: receipt, j: 2 }); } catch (e: any) { notAg = e.status; }
check("tamper: tender tx passed as agreement -> 404 not_found", notAg === 404);

log(failures === 0 ? "E2E CHAIN RESULT: PASS" : `E2E CHAIN RESULT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
