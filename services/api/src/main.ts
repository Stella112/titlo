import { existsSync, readFileSync } from "node:fs";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient } from "@titlo/ckb";
import { ContractAuditor } from "./ai.js";
import { loadConfig } from "./config.js";
import { demoLimitsFromEnv } from "./demo.js";
import { buildServer } from "./server.js";
import { TitloService } from "./service.js";
import { Store } from "./store.js";
import { Audit, type LenderKey } from "./audit.js";
import { Webhooks } from "./webhooks.js";

const cfg = loadConfig();
const store = new Store(cfg.dataFile, cfg.storeKey);
await store.load();
const ckbSigner = new ccc.SignerCkbPrivateKey(testnetClient(), cfg.ckbLenderPrivkey);
const svc = new TitloService(store, new FiberClient(cfg.lenderRpcUrl, undefined, process.env.LENDER_RPC_TOKEN), ckbSigner);
svc.hub = { pubkey: cfg.hubPubkey, peerId: cfg.hubPeerId, wssAddr: cfg.hubWssAddr, feePpm: process.env.HUB_FEE_PPM ?? "0x3e8", tlcExpiryDelta: process.env.HUB_TLC_EXPIRY_DELTA ?? "0xdbba00" };
// Phase 8: titlo-lock code cell (written by packages/ckb/scripts/phase8-gate.ts); title custody is off without it.
const lockFile = process.env.TITLO_LOCK_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-deployment.json";
if (existsSync(lockFile)) svc.titleLock = JSON.parse(readFileSync(lockFile, "utf8"));
// Security review: titlo-lock v2 (domain-separated chain, per-cell output checks) for v2 agreements.
const lockFileV2 = process.env.TITLO_LOCK_V2_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-v2-deployment.json";
if (existsSync(lockFileV2)) svc.titleLockV2 = JSON.parse(readFileSync(lockFileV2, "utf8"));
// C29: titlo-lock v3 (completion authorisation, challenge window, no lender reclaim) for every new title.
const lockFileV3 = process.env.TITLO_LOCK_V3_DEPLOYMENT || "/opt/titlo/data/titlo-lock-v3-deployment.json";
if (existsSync(lockFileV3)) svc.titleLockV3 = JSON.parse(readFileSync(lockFileV3, "utf8"));
// tNGN (testnet xUDT), issued in Phase 9 by packages/ckb/scripts/issue-tngn.ts.
const tngnFile = process.env.TNGN_FILE ?? "/opt/titlo/data/tngn.json";
if (existsSync(tngnFile)) svc.tngn = JSON.parse(readFileSync(tngnFile, "utf8")).script;
svc.demoLimits = demoLimitsFromEnv(process.env);
// Simulated POS agent: Titlo's own test node pays demo invoices (real Fiber testnet payment, pretend cash).
if (process.env.AGENT_RPC_URL) svc.agent = new FiberClient(process.env.AGENT_RPC_URL, undefined, process.env.AGENT_RPC_TOKEN);
// The hub's RPC, used only to close a channel whose owner lost the phone and proved it with the old node key.
if (process.env.HUB_RPC_URL) svc.hubNode = new FiberClient(process.env.HUB_RPC_URL, undefined, process.env.HUB_RPC_TOKEN);
await svc.init();

// Tracker: non-overlapping poll of open invoices + hold deadline enforcement.
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try { await svc.tick(); await svc.side?.tick(); } finally { running = false; }
}, cfg.pollMs);

// Lender keys with per-key caps (Phase 11). The optional "agent" key is the one to give an AI assistant.
const CKB = 100_000_000n;
const ckbEnv = (k: string, d: bigint) => (process.env[k] ? BigInt(process.env[k]!) : d);
const keys: LenderKey[] = [{ id: "lender", token: cfg.bearerLender, caps: {
  rebatePerCall: ckbEnv("LENDER_CAP_REBATE_PER_CALL", 10n * CKB), rebatePerDay: ckbEnv("LENDER_CAP_REBATE_PER_DAY", 50n * CKB), holdActionsPerDay: Number(process.env.LENDER_CAP_HOLD_ACTIONS_PER_DAY ?? 200) } }];
if (process.env.API_BEARER_LENDER_AGENT) keys.push({ id: "agent", token: process.env.API_BEARER_LENDER_AGENT, caps: {
  rebatePerCall: ckbEnv("AGENT_CAP_REBATE_PER_CALL", 1n * CKB), rebatePerDay: ckbEnv("AGENT_CAP_REBATE_PER_DAY", 2n * CKB), holdActionsPerDay: Number(process.env.AGENT_CAP_HOLD_ACTIONS_PER_DAY ?? 20) } });
const dataDir = cfg.dataFile.replace(/[\\/][^\\/]+$/, "");
const audit = new Audit(process.env.AUDIT_FILE ?? `${dataDir}/audit.jsonl`, keys);
await audit.load();
const webhooks = new Webhooks(process.env.WEBHOOKS_FILE ?? `${dataDir}/webhooks.json`);
await webhooks.load();
svc.webhooks = webhooks;
const anchorAudit = () => svc.anchorAudit(audit.head()).catch((e: Error) => console.error(`audit anchor: ${e.message}`));
setInterval(anchorAudit, 3_600_000);
setTimeout(anchorAudit, 120_000);

const auditor = new ContractAuditor(process.env.FORTYTWO_API_KEY);
svc.enableSide(process.env.FORTYTWO_API_KEY ? auditor : undefined);
const app = buildServer(svc, { buyer: cfg.bearerBuyer, scheme: process.env.API_BEARER_SCHEME }, audit, webhooks, auditor);
await app.listen({ port: cfg.port, host: cfg.host });
