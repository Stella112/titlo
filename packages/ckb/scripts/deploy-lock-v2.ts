/** Security review: deploy titlo-lock v2 (domain-separated chain + per-cell output checks) as a new code cell. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ccc, testnetClient, deployLock } from "../src/index";
const FILE = process.env.TITLO_LOCK_V2_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-v2-deployment.json";
const bin = readFileSync(new URL("../assets/titlo-lock.bin", import.meta.url));
if (existsSync(FILE)) { const d = JSON.parse(readFileSync(FILE, "utf8")); if (d.codeHash === ccc.hashCkb(bin)) { console.log("already deployed", d); process.exit(0); } }
const lender = new ccc.SignerCkbPrivateKey(testnetClient(), process.env.CKB_LENDER_PRIVKEY!);
const dep = await deployLock(lender, bin);
writeFileSync(FILE, JSON.stringify(dep, null, 2));
console.log("titlo-lock v2 deployed:", dep, "https://testnet.explorer.nervos.org/transaction/" + dep.txHash);
