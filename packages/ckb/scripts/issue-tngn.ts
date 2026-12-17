/** Phase 9: issue tNGN (testnet xUDT) to the hub and buyer-test Fiber nodes' funding locks. Writes the token info file. */
import { writeFileSync } from "node:fs";
import { FiberClient } from "@titlo/fiber";
import { ccc, testnetClient, mintTngn, tngnBalance, tngnUnits, fmtTngn, EXPLORER } from "../src/index";

const OUT = process.env.TNGN_FILE ?? "/opt/titlo/data/tngn.json";
const client = testnetClient();
const issuer = new ccc.SignerCkbPrivateKey(client, process.env.CKB_LENDER_PRIVKEY!);
const lockOf = async (rpc: string) => {
  const s = (await new FiberClient(rpc).nodeInfo()).default_funding_lock_script;
  return ccc.Script.from({ codeHash: s.code_hash, hashType: s.hash_type as ccc.HashTypeLike, args: s.args });
};
const hub = await lockOf("http://127.0.0.1:8227"), buyer = await lockOf("http://127.0.0.1:8247");
const amount = tngnUnits(10_000_000);
const { txHash, type } = await mintTngn(issuer, [{ lock: hub, units: amount }, { lock: buyer, units: amount }]);
console.log(`mint tx ${EXPLORER}${txHash}`);
console.log(`tNGN type script code_hash ${type.codeHash} hash_type ${type.hashType} args ${type.args}`);
console.log(`hub   balance ${fmtTngn(await tngnBalance(client, hub, type))}`);
console.log(`buyer balance ${fmtTngn(await tngnBalance(client, buyer, type))}`);
writeFileSync(OUT, JSON.stringify({ name: "tNGN", label: "tNGN (testnet)", decimals: 2, mint_tx: txHash, script: { code_hash: type.codeHash, hash_type: type.hashType, args: type.args } }, null, 2));
process.exit(0);
