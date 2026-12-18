/** The weekly record job, run for real once: same code and lender key as the server, on a copy of one agreement whose last record is dated 8 days back. */
import { readFileSync, existsSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { ccc, testnetClient, readRecord, EXPLORER } from "@titlo/ckb"; import { FiberClient } from "@titlo/fiber";
import { loadConfig } from "../src/config.js"; import { Store } from "../src/store.js"; import { TitloService } from "../src/service.js";
const cfg = loadConfig(), live = new Store(cfg.dataFile, cfg.storeKey); await live.load();
const src = live.all().filter((a) => !a.demo && !a.returnedAt && a.onchain.agreementTx && a.chain.last >= 1 && (a.chainVersion ?? 1) === 2).at(-1)!;
const store = new Store(join(tmpdir(), `titlo-weekly-${process.pid}.json`), cfg.storeKey); (store as any).data.agreements[src.id] = structuredClone(src); const a = store.get(src.id)!;
const svc = new TitloService(store, new FiberClient(cfg.lenderRpcUrl, undefined, process.env.LENDER_RPC_TOKEN), new ccc.SignerCkbPrivateKey(testnetClient(), cfg.ckbLenderPrivkey)) as any;
let fail = 0; const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; console.log(new Date().toISOString().slice(11, 19), ok ? "PASS" : "FAIL", l, x); };
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString(); a.onchain.anchors = []; if (a.acceptance) a.acceptance.at = ago(6); a.createdAt = ago(6);
await svc.maybeAnchor(a); check("6 days: nothing written", a.onchain.anchors.length === 0);
if (a.acceptance) a.acceptance.at = ago(8); a.createdAt = ago(8);
await svc.maybeAnchor(a); const w = a.onchain.anchors[0] as any; check("8 days: record written", a.onchain.anchors.length === 1, w && EXPLORER + w.txHash);
await svc.maybeAnchor(a); a.onchain.anchors[0]!.at = ago(8); await svc.maybeAnchor(a); check("no new payments: no second record", a.onchain.anchors.length === 1);
let r: any = null; for (let i = 0; i < 12 && !r; i++) { r = await readRecord(testnetClient(), w.txHash).catch(() => null); if (!r) await new Promise((x) => setTimeout(x, 3000)); }
check("read back from CKB: lender signature valid, right agreement and day, no raw receipt", !!r && r.sigValid && r.record.agreement_id === a.id && r.record.j === a.chain.last && r.record.commitment === w.commitment && !JSON.stringify(r.record).includes(a.receipts.at(-1)?.link ?? "none"), `${a.id.slice(0, 12)} day ${a.chain.last}`);
console.log(fail ? "WEEKLY: FAIL" : "WEEKLY: PASS"); process.exit(fail ? 1 : 0);
