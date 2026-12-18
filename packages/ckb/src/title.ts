/**
 * Title (Spore) + deposit custody under contracts/titlo-lock (CKB testnet).
 * titlo-lock args (112 B) = x0 | n u64 LE | buyer_lock_hash | lender_lock_hash | timeout_since u64 LE.
 * Release path (a): witness lock 0x00‖x_N, all outputs to the buyer lock, fee ≤ 1 CKB from the group.
 */
import { ccc } from "@ckb-ccc/core";
import { createSpore, findSpore, getSporeScriptInfo } from "@ckb-ccc/spore";
import { assembleTransferSporeAction, injectCobuild } from "@ckb-ccc/spore/advanced";
import { waitCommitted } from "./chain";

export type LockDeployment = { txHash: ccc.Hex; index: number; codeHash: ccc.Hex; hashType: "data2" };

export function titloLockArgs(p: { x0: ccc.HexLike; n: number; buyerLockHash: ccc.HexLike; lenderLockHash: ccc.HexLike; timeoutSince?: bigint }): ccc.Hex {
  const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
  const parts = [ccc.bytesFrom(p.x0), u64(BigInt(p.n)), ccc.bytesFrom(p.buyerLockHash), ccc.bytesFrom(p.lenderLockHash), u64(p.timeoutSince ?? 0n)];
  if (parts[0]!.length !== 32 || parts[2]!.length !== 32 || parts[3]!.length !== 32) throw new Error("titloLockArgs: 32-byte fields expected");
  return ccc.hexFrom(ccc.bytesConcat(...parts));
}
export function titloLockScript(d: LockDeployment, args: ccc.HexLike) {
  return ccc.Script.from({ codeHash: d.codeHash, hashType: d.hashType, args });
}
/** Relative since, block-number metric (top bit set = relative; metric bits 00 = block number). */
export const relativeBlocks = (blocks: bigint) => (1n << 63n) | blocks;

/** Deploy the titlo-lock binary as a code cell owned by the signer. */
export async function deployLock(signer: ccc.Signer, binary: Uint8Array): Promise<LockDeployment> {
  const { script } = await signer.getRecommendedAddressObj();
  const tx = ccc.Transaction.from({ outputs: [{ lock: script }], outputsData: [ccc.hexFrom(binary)] });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);
  const txHash = await signer.sendTransaction(tx);
  await waitCommitted(signer.client, txHash, 300_000);
  return { txHash, index: 0, codeHash: ccc.hashCkb(binary), hashType: "data2" };
}

/** One tx: deposit cell + title Spore, both locked by titlo-lock. Signer (lender) pays. */
export async function mintTitle(signer: ccc.Signer, p: {
  lock: ccc.Script; depositShannons: bigint; content: Record<string, unknown>;
  /** Token deposit (e.g. tNGN): the deposit cell carries this xUDT amount. The signer must be the xUDT issuer (owner mode). */
  depositUdt?: { type: ccc.ScriptLike; amount: bigint };
}) {
  const base = ccc.Transaction.from({
    outputs: [{ lock: p.lock, capacity: p.depositShannons, ...(p.depositUdt ? { type: p.depositUdt.type } : {}) }],
    outputsData: [p.depositUdt ? ccc.hexFrom(ccc.numLeToBytes(p.depositUdt.amount, 16)) : "0x"],
  });
  if (p.depositUdt) await base.addCellDepsOfKnownScripts(signer.client, ccc.KnownScript.XUdt);
  const occupied = BigInt(base.outputs[0]!.occupiedSize + ccc.bytesFrom(base.outputsData[0]!).length) * 100_000_000n;
  if (p.depositShannons < occupied) throw new Error(`deposit cell needs >= ${occupied} shannons (occupied size)`);
  const { tx, id } = await createSpore({
    signer, to: p.lock, tx: base,
    data: { contentType: "application/json", content: ccc.bytesFrom(JSON.stringify(p.content), "utf8") },
  });
  await tx.completeFeeBy(signer);
  const txHash = await signer.sendTransaction(tx);
  await waitCommitted(signer.client, txHash, 300_000);
  const sporeIndex = tx.outputs.findIndex((o) => o.type?.args === id);
  return { txHash, sporeId: id, depositOutPoint: { txHash, index: 0 }, sporeOutPoint: { txHash, index: sporeIndex } };
}

/**
 * Build the release tx: Spore + deposit -> buyer lock, unlocked by x_N (path a). No signature needed.
 * `link` may be any 32-byte value: a wrong link builds a tx that the chain rejects (used for tamper tests).
 */
export async function buildRelease(client: ccc.Client, p: {
  deployment: LockDeployment; sporeId: ccc.HexLike; depositOutPoint: ccc.OutPointLike; link: ccc.HexLike; to: ccc.ScriptLike; feeShannons?: bigint;
}) {
  const s = await findSpore(client, p.sporeId);
  if (!s) throw new Error("spore not found (already released?)");
  const dep = await client.getCell(p.depositOutPoint);
  if (!dep) throw new Error("deposit cell not found");
  const fee = p.feeShannons ?? 100_000n; // 0.001 CKB; script caps fee at 1 CKB
  const to = ccc.Script.from(p.to);
  const tx = ccc.Transaction.from({
    cellDeps: [{ outPoint: { txHash: p.deployment.txHash, index: p.deployment.index }, depType: "code" }],
    inputs: [{ previousOutput: s.cell.outPoint }, { previousOutput: dep.outPoint }],
    outputs: [
      { lock: to, type: s.cell.cellOutput.type, capacity: s.cell.cellOutput.capacity },
      // A token deposit (xUDT) keeps its type and amount; only the lock changes.
      { lock: to, capacity: dep.cellOutput.capacity - fee, ...(dep.cellOutput.type ? { type: dep.cellOutput.type } : {}) },
    ],
    outputsData: [s.cell.outputData, dep.outputData],
  });
  await tx.addCellDepInfos(client, getSporeScriptInfo(client).cellDeps);
  if (dep.cellOutput.type) await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
  tx.setWitnessArgsAt(0, ccc.WitnessArgs.from({ lock: ccc.hexFrom(ccc.bytesConcat([0], ccc.bytesFrom(p.link))) }));
  tx.setWitnessAt(1, "0x");
  if (s.scriptInfo.cobuild) injectCobuild(tx, [assembleTransferSporeAction(s.cell.cellOutput, tx.outputs[0]!)]);
  return tx;
}

export async function releaseTitle(client: ccc.Client, p: Parameters<typeof buildRelease>[1]) {
  const tx = await buildRelease(client, p);
  const txHash = await client.sendTransaction(tx);
  await waitCommitted(client, txHash, 300_000);
  return { txHash };
}

/**
 * Agreed return (titlo-lock path b, witness 0x01): lender + buyer co-sign. The deposit (CKB or tNGN cell) goes to the
 * buyer, the title Spore goes back to the lender (product returned). Inputs: [spore, deposit, lender cell, buyer cell];
 * the buyer's cell returns to the buyer, the lender's cell (less the fee) to the lender.
 * Signing order: the lender's witness placeholder is prepared here; the buyer signs next (JoyID adds its own cell deps
 * before signing), and the lender signs last (signOnlyTransaction), so no signature is invalidated.
 */
export async function buildCoRelease(lender: ccc.Signer, p: {
  deployment: LockDeployment; sporeId: ccc.HexLike; depositOutPoint: ccc.OutPointLike; buyerLock: ccc.ScriptLike; buyerCell: ccc.OutPointLike;
  /** A lender cell reserved for this tx (non-empty data, so ordinary capacity collection never spends it meanwhile). */
  lenderCell: ccc.OutPointLike; feeShannons?: bigint;
}) {
  const client = lender.client;
  const s = await findSpore(client, p.sporeId);
  if (!s) throw new Error("spore not found (already released?)");
  const dep = await client.getCell(p.depositOutPoint);
  if (!dep) throw new Error("deposit cell not found");
  const bc = await client.getCell(p.buyerCell);
  if (!bc) throw new Error("buyer co-sign cell not found");
  const buyerLock = ccc.Script.from(p.buyerLock);
  if (!bc.cellOutput.lock.eq(buyerLock)) throw new Error("buyer cell is not under the buyer's lock");
  const lenderLock = (await lender.getRecommendedAddressObj()).script;
  const lc = await client.getCell(p.lenderCell);
  if (!lc || !lc.cellOutput.lock.eq(lenderLock)) throw new Error("reserved lender cell not found");
  const fee = p.feeShannons ?? 200_000n;
  const tx = ccc.Transaction.from({
    cellDeps: [{ outPoint: { txHash: p.deployment.txHash, index: p.deployment.index }, depType: "code" }],
    inputs: [{ previousOutput: s.cell.outPoint }, { previousOutput: dep.outPoint }, { previousOutput: lc.outPoint }, { previousOutput: bc.outPoint }],
    outputs: [
      { lock: lenderLock, type: s.cell.cellOutput.type, capacity: s.cell.cellOutput.capacity },
      { lock: buyerLock, capacity: dep.cellOutput.capacity, ...(dep.cellOutput.type ? { type: dep.cellOutput.type } : {}) },
      { lock: lenderLock, capacity: lc.cellOutput.capacity - fee },
      { lock: buyerLock, capacity: bc.cellOutput.capacity },
    ],
    outputsData: [s.cell.outputData, dep.outputData, "0x", bc.outputData],
  });
  await tx.addCellDepInfos(client, getSporeScriptInfo(client).cellDeps);
  if (dep.cellOutput.type) await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
  tx.setWitnessArgsAt(0, ccc.WitnessArgs.from({ lock: "0x01" }));
  tx.setWitnessAt(1, "0x");
  if (s.scriptInfo.cobuild) injectCobuild(tx, [assembleTransferSporeAction(s.cell.cellOutput, tx.outputs[0]!)]);
  return lender.prepareTransaction(tx);
}

/** The parts of a co-release tx the buyer must not change: inputs, outputs and data (cell deps and witnesses may differ). */
export function coReleaseFingerprint(tx: ccc.Transaction) {
  return ccc.hashCkb(ccc.bytesFrom(JSON.stringify({
    i: tx.inputs.map((x) => [x.previousOutput.txHash, x.previousOutput.index.toString(), x.since.toString()]),
    o: tx.outputs.map((x) => [x.capacity.toString(), x.lock.hash(), x.type?.hash() ?? null]),
    d: tx.outputsData,
  }), "utf8"));
}
