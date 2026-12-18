/**
 * Title and deposit custody under contracts/titlo-lock-v3 (C4, C29). Two ways to the buyer:
 *  - completeTitle: final receipt + the lender's signature on the transaction (the completion authorisation);
 *  - startRelease, wait for the window, finishRelease: for a lender who does not answer. The lender can only answer with
 *    challengeRelease, which publishes a signed record of unpaid days.
 * The lender has no path of its own. See contracts/titlo-lock-v3/src/main.rs for the rules CKB enforces.
 */
import { ccc } from "@ckb-ccc/core";
import { findSpore, getSporeScriptInfo } from "@ckb-ccc/spore";
import { assembleTransferSporeAction, injectCobuild } from "@ckb-ccc/spore/advanced";
import { titloLockScript, type LockDeployment } from "./title";

const u64 = (v: bigint) => ccc.numLeToBytes(v, 8);
export interface LockV3Terms { x0: ccc.HexLike; n: number; buyerLockHash: ccc.HexLike; lenderLockHash: ccc.HexLike; windowBlocks: bigint; pending?: boolean }
export const windowSince = (blocks: bigint) => (1n << 63n) | blocks; // relative, block number

export function titloLockV3Args(p: LockV3Terms): ccc.Hex {
  if (p.windowBlocks < 1n || p.windowBlocks >= 1n << 56n) throw new Error("challenge window out of range");
  const a = ccc.bytesConcat(ccc.bytesFrom(p.x0), u64(BigInt(p.n)), ccc.bytesFrom(p.buyerLockHash), ccc.bytesFrom(p.lenderLockHash), u64(windowSince(p.windowBlocks)), [p.pending ? 1 : 0]);
  if (a.length !== 113) throw new Error("titloLockV3Args: 32-byte fields expected");
  return ccc.hexFrom(a);
}
/** The rules of a guarded cell, read back from its lock args. */
export function readLockV3(args: ccc.HexLike): LockV3Terms & { x0: ccc.Hex; buyerLockHash: ccc.Hex; lenderLockHash: ccc.Hex; pending: boolean } {
  const b = ccc.bytesFrom(args);
  if (b.length !== 113) throw new Error("not a titlo-lock v3 cell");
  return { x0: ccc.hexFrom(b.slice(0, 32)), n: Number(ccc.numLeFromBytes(b.slice(32, 40))), buyerLockHash: ccc.hexFrom(b.slice(40, 72)), lenderLockHash: ccc.hexFrom(b.slice(72, 104)),
    windowBlocks: ccc.numLeFromBytes(b.slice(104, 112)) & ((1n << 56n) - 1n), pending: b[112] === 1 };
}
const withState = (args: ccc.HexLike, s: 0 | 1) => ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(args).slice(0, 112), [s]));
const CHALLENGE_TAG = "TITLO/challenge/v1";
export const challengeRecord = (x0: ccc.HexLike, units: number, evidence: ccc.HexLike) =>
  ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(CHALLENGE_TAG, "utf8"), ccc.bytesFrom(x0), u64(BigInt(units)), ccc.bytesFrom(evidence)));

export interface Guarded { deployment: LockDeployment; sporeId: ccc.HexLike; depositOutPoint: ccc.OutPointLike }
/** Both guarded cells in, the same cells out under `lockOf(args)`. Extra inputs (signers, fees) are added by the caller. */
async function move(client: ccc.Client, g: Guarded, witness: ccc.Bytes, lockOf: (args: ccc.Hex) => ccc.Script, o: { since?: bigint; fee?: bigint } = {}) {
  const s = await findSpore(client, g.sporeId);
  if (!s) throw new Error("title not found on CKB");
  const dep = await client.getCell(g.depositOutPoint);
  if (!dep) throw new Error("deposit cell not found on CKB");
  const lock = s.cell.cellOutput.lock;
  if (lock.codeHash !== g.deployment.codeHash || !dep.cellOutput.lock.eq(lock)) throw new Error("the title and deposit are not held by this lock");
  const to = lockOf(lock.args), since = o.since ?? 0n;
  const tx = ccc.Transaction.from({
    cellDeps: [{ outPoint: { txHash: g.deployment.txHash, index: g.deployment.index }, depType: "code" }],
    inputs: [{ previousOutput: s.cell.outPoint, since }, { previousOutput: dep.outPoint, since }],
    outputs: [
      { lock: to, type: s.cell.cellOutput.type, capacity: s.cell.cellOutput.capacity },
      { lock: to, capacity: dep.cellOutput.capacity - (o.fee ?? 0n), ...(dep.cellOutput.type ? { type: dep.cellOutput.type } : {}) },
    ],
    outputsData: [s.cell.outputData, dep.outputData],
  });
  await tx.addCellDepInfos(client, getSporeScriptInfo(client).cellDeps);
  if (dep.cellOutput.type) await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
  tx.setWitnessArgsAt(0, ccc.WitnessArgs.from({ lock: ccc.hexFrom(witness) }));
  tx.setWitnessAt(1, "0x");
  if (s.scriptInfo.cobuild) injectCobuild(tx, [assembleTransferSporeAction(s.cell.cellOutput, tx.outputs[0]!)]);
  return tx;
}
const mode = (m: number, x?: ccc.HexLike) => ccc.bytesConcat([m], x ? ccc.bytesFrom(x) : []);

/** Lender present: the lender's own cell pays the fee, and signing it is the completion authorisation. */
export async function buildComplete(lender: ccc.Signer, g: Guarded, p: { link: ccc.HexLike; to: ccc.ScriptLike }) {
  const tx = await move(lender.client, g, mode(0, p.link), () => ccc.Script.from(p.to));
  await tx.completeFeeBy(lender);
  return tx;
}
/** Lender silent, step 1: needs a signature (and the fee) from the buyer's wallet. `feeRate` allows for a large passkey signature. */
export async function buildStart(buyer: ccc.Signer, g: Guarded, link: ccc.HexLike, feeRate?: bigint) {
  const tx = await move(buyer.client, g, mode(3, link), (a) => titloLockScript(g.deployment, withState(a, 1)));
  await tx.completeFeeBy(buyer, feeRate);
  return tx;
}
/** Step 2, after the window: no signature at all. CKB rejects it while the window is open. */
export async function buildFinish(client: ccc.Client, g: Guarded, to: ccc.ScriptLike, fee = 100_000n) {
  const s = await findSpore(client, g.sporeId);
  if (!s) throw new Error("title not found on CKB");
  return move(client, g, mode(4), () => ccc.Script.from(to), { since: windowSince(readLockV3(s.cell.cellOutput.lock.args).windowBlocks), fee });
}
/** The lender's only answer to a release in progress: a public record saying how many days are really paid. */
export async function buildChallenge(lender: ccc.Signer, g: Guarded, units: number, evidence: ccc.HexLike) {
  const { script } = await lender.getRecommendedAddressObj();
  let x0: ccc.Hex = "0x";
  const tx = await move(lender.client, g, mode(5), (a) => { x0 = readLockV3(a).x0; return titloLockScript(g.deployment, withState(a, 0)); });
  tx.addOutput({ lock: script }, challengeRecord(x0, units, evidence));
  await tx.completeFeeBy(lender);
  return tx;
}

export type TitleState = { state: "held" | "pending" | "buyer" | "elsewhere"; blocksLeft?: number; windowBlocks?: number; depositOutPoint?: { txHash: ccc.Hex; index: number } };
/** Where the title is now, from CKB alone. */
export async function titleState(client: ccc.Client, d: LockDeployment, sporeId: ccc.HexLike, buyerLockHash: ccc.HexLike): Promise<TitleState> {
  const s = await findSpore(client, sporeId);
  if (!s) return { state: "elsewhere" };
  const lock = s.cell.cellOutput.lock;
  if (lock.hash() === ccc.hexFrom(buyerLockHash)) return { state: "buyer" };
  if (lock.codeHash !== d.codeHash) return { state: "elsewhere" };
  const t = readLockV3(lock.args), windowBlocks = Number(t.windowBlocks);
  if (!t.pending) return { state: "held", windowBlocks };
  const [tx, tip] = await Promise.all([client.getTransaction(s.cell.outPoint.txHash), client.getTip()]);
  const age = tx?.blockNumber !== undefined ? tip - tx.blockNumber : 0n;
  return { state: "pending", windowBlocks, blocksLeft: Math.max(0, windowBlocks - Number(age)), depositOutPoint: { txHash: s.cell.outPoint.txHash, index: 1 } };
}
/** The transaction that created the title's current cell. */
export async function findTitleTx(client: ccc.Client, sporeId: ccc.HexLike) { return (await findSpore(client, sporeId))?.cell.outPoint.txHash ?? null; }
