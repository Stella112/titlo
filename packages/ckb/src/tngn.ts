/**
 * tNGN (testnet): a test naira token, issued as an xUDT on CKB testnet. Not real money.
 * Script: CCC KnownScript.XUdt (testnet code_hash 0x25c29dc3…, hash_type type), args = issuer (lender) lock hash
 * (owner mode: minting needs an input locked by the issuer). Amount: u128 LE in the first 16 bytes of cell data.
 * 2 decimals: 1 tNGN = 100 base units (kobo).
 */
import { ccc } from "@ckb-ccc/core";
import { waitCommitted } from "./chain";

export const TNGN = { label: "tNGN (testnet)", decimals: 2 } as const;
export const tngnUnits = (naira: number | bigint) => BigInt(naira) * 100n;
export const fmtTngn = (units: bigint | string) => {
  const u = BigInt(units);
  return `${(u / 100n).toLocaleString("en-US")}.${(u % 100n).toString().padStart(2, "0")} tNGN (testnet)`;
};

export async function tngnTypeScript(client: ccc.Client, issuerLockHash: ccc.HexLike) {
  return ccc.Script.fromKnownScript(client, ccc.KnownScript.XUdt, issuerLockHash);
}

/** Mint tNGN to each recipient lock (issuer = signer). */
export async function mintTngn(issuer: ccc.Signer, to: { lock: ccc.ScriptLike; units: bigint }[]) {
  const issuerLock = (await issuer.getRecommendedAddressObj()).script;
  const type = await tngnTypeScript(issuer.client, issuerLock.hash());
  const tx = ccc.Transaction.from({
    outputs: to.map((r) => ({ lock: r.lock, type })),
    outputsData: to.map((r) => ccc.hexFrom(ccc.numLeToBytes(r.units, 16))),
  });
  await tx.addCellDepsOfKnownScripts(issuer.client, ccc.KnownScript.XUdt);
  await tx.completeInputsByCapacity(issuer);
  await tx.completeFeeBy(issuer);
  const txHash = await issuer.sendTransaction(tx);
  await waitCommitted(issuer.client, txHash, 300_000);
  return { txHash, type };
}

/** Sum of tNGN held by a lock (indexer). */
export async function tngnBalance(client: ccc.Client, lock: ccc.ScriptLike, type: ccc.ScriptLike) {
  let sum = 0n;
  for await (const c of client.findCells({ script: lock, scriptType: "lock", scriptSearchMode: "exact", filter: { script: type }, withData: true }))
    sum += ccc.numLeFromBytes(ccc.bytesFrom(c.outputData).slice(0, 16));
  return sum;
}
