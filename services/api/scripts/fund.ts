/** Sends testnet CKB from the lender's test wallet. Usage: CKB_LENDER_PRIVKEY=... tsx scripts/fund.ts <ckb> <address or lock script as JSON> ... */
import { ccc, testnetClient, waitCommitted } from "@titlo/ckb";
const client = testnetClient(), from = new ccc.SignerCkbPrivateKey(client, process.env.CKB_LENDER_PRIVKEY!), [amount, ...to] = process.argv.slice(2);
const tx = ccc.Transaction.from({ outputs: [] });
for (const t of to) {
  const j = t.startsWith("{") ? JSON.parse(t) : null;
  const addr = j ? ccc.Address.fromScript(ccc.Script.from({ codeHash: j.code_hash, hashType: j.hash_type, args: j.args }), client).toString() : t;
  if (!addr.startsWith("ckt1")) throw new Error("testnet addresses only");
  tx.addOutput({ lock: (await ccc.Address.fromString(addr, client)).script, capacity: ccc.fixedPointFrom(amount!) }); console.log(amount, "CKB to", addr);
}
await tx.completeInputsByCapacity(from); await tx.completeFeeBy(from);
const h = await from.sendTransaction(tx); await waitCommitted(client, h, 180_000); console.log("sent", h); process.exit(0);
