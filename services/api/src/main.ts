import { existsSync, readFileSync } from "node:fs";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient } from "@titlo/ckb";
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";
import { TitloService } from "./service.js";
import { Store } from "./store.js";

const cfg = loadConfig();
const store = new Store(cfg.dataFile, cfg.storeKey);
await store.load();
const ckbSigner = new ccc.SignerCkbPrivateKey(testnetClient(), cfg.ckbLenderPrivkey);
const svc = new TitloService(store, new FiberClient(cfg.lenderRpcUrl), ckbSigner);
svc.hub = { pubkey: cfg.hubPubkey, peerId: cfg.hubPeerId, wssAddr: cfg.hubWssAddr, feePpm: process.env.HUB_FEE_PPM ?? "0x3e8", tlcExpiryDelta: process.env.HUB_TLC_EXPIRY_DELTA ?? "0xdbba00" };
// Phase 8: titlo-lock code cell (written by packages/ckb/scripts/phase8-gate.ts); title custody is off without it.
const lockFile = process.env.TITLO_LOCK_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-deployment.json";
if (existsSync(lockFile)) svc.titleLock = JSON.parse(readFileSync(lockFile, "utf8"));
await svc.init();

// Tracker: non-overlapping poll of open invoices + hold deadline enforcement.
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try { await svc.tick(); } finally { running = false; }
}, cfg.pollMs);

const app = buildServer(svc, { lender: cfg.bearerLender, buyer: cfg.bearerBuyer });
await app.listen({ port: cfg.port, host: cfg.host });
