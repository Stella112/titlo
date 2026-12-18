/**
 * Titlo's register of approved lenders (CKB testnet). Run by the registrar only; the API never loads this key.
 *   REGISTRAR_PRIVKEY=... tsx scripts/registrar.ts pubkey | list | approve <name> <lender ckb pubkey> <lender node pubkey> | revoke <tx>
 */
import { approvals, ccc, checkLender, testnetClient, waitCommitted, writeRecord, EXPLORER } from "@titlo/ckb";
const key = process.env.REGISTRAR_PRIVKEY; if (!key) throw new Error("REGISTRAR_PRIVKEY is required");
const client = testnetClient(), me = new ccc.SignerCkbPrivateKey(client, key), [cmd, ...a] = process.argv.slice(2);
if (cmd === "pubkey") console.log(me.publicKey, await me.getRecommendedAddress());
else if (cmd === "list") { for await (const x of approvals(client, me.publicKey)) console.log(x.body.name, x.body.lender_pubkey, x.body.lender_node_pubkey, x.body.at, x.outPoint.txHash); }
else if (cmd === "approve") {
  const [name, lender, node] = a; if (!name || !/^0x0[23][0-9a-f]{64}$/i.test(lender ?? "") || !/^0[23][0-9a-f]{64}$/i.test(node ?? "")) throw new Error("approve <name> <lender ckb pubkey 0x..> <lender node pubkey>");
  if ((await checkLender(client, lender!, undefined, me.publicKey)).approved) throw new Error("already on the register; revoke the old entry first");
  const r = await writeRecord(me, "lender", { lender_pubkey: lender!, lender_node_pubkey: node!, name, network: "testnet", at: new Date().toISOString() });
  console.log("approved", r.explorer, JSON.stringify(await checkLender(client, lender!, node, me.publicKey)));
} else if (cmd === "revoke") {
  const tx = ccc.Transaction.from({ inputs: [{ previousOutput: { txHash: a[0]!, index: 0 } }] }), { script: lock } = await me.getRecommendedAddressObj();
  tx.addOutput({ lock }); await tx.completeInputsByCapacity(me); await tx.completeFeeChangeToOutput(me, 0);
  const h = await me.sendTransaction(tx); await waitCommitted(client, h, 180_000); console.log("revoked", EXPLORER + h);
} else throw new Error("pubkey | list | approve | revoke");
client && process.exit(0);
