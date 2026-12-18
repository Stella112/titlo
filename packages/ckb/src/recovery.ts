/**
 * Getting the buyer's money out of an old Fiber v0.10.1 channel after the phone that held it is gone.
 *
 * The backup keeps one thing per channel: the key that can claim the buyer's side after a close. It cannot
 * publish an old channel state, so a restored phone can never be penalised. The hub closes the channel with its
 * own latest state; after the on-chain delay (one epoch, about 4 hours) the hub takes its side, and the buyer
 * claims the rest here, with nothing but this key.
 *
 * Sources: fiber v0.10.1 crates/fiber-types/src/{channel,watchtower}.rs, crates/fiber-lib/src/watchtower/actor.rs;
 * nervosnetwork/fiber-scripts contracts/commitment-lock/src/main.rs (args: 57 or 58 bytes).
 */
import { ccc } from "@ckb-ccc/core";

export interface OldChannel { channel_id: string; outpoint: string; settlement_key: string; currency: "CKB" | "tNGN" }

const utf8 = new TextEncoder();
const strip = (h: string) => (h.startsWith("0x") ? h.slice(2) : h).toLowerCase();
const EMPTY_WITNESS = "10000000100000001000000010000000"; // 16, 16, 16, 16 as u32 LE
const ZERO36 = "00".repeat(36);
const salted = (data: Uint8Array, salt: Uint8Array) => ccc.bytesFrom(ccc.hashCkb(ccc.bytesConcat(salt, data)));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Finds the settlement key inside a stored channel state. The three keys are stored one after another and each is
 * derived from the one before, so a match is proof that these are the right bytes; nothing is guessed.
 */
export function settlementKeyFromState(state: Uint8Array): `0x${string}` | null {
  const s1 = utf8.encode("HTLC base key"), s2 = utf8.encode("musig nocne"); // spelled like this in Fiber
  for (let i = 0; i + 96 <= state.length; i++) {
    if (!same(salted(state.subarray(i, i + 32), s1), state.subarray(i + 32, i + 64))) continue;
    if (same(salted(state.subarray(i + 32, i + 64), s2), state.subarray(i + 64, i + 96))) return ccc.hexFrom(state.slice(i + 32, i + 64));
  }
  return null;
}

/** Text the old phone's node key signs to ask for its channel to be closed. */
export const closeMessage = (agreementId: string, channelId: string, at: string) =>
  `Titlo (CKB testnet) - close my old payment channel ${channelId.toLowerCase()} for agreement ${agreementId.toLowerCase()} at ${at}`;

export interface Settlement { htlcs: number; script: string; unlock: number }
/** Reads the settlement part of a commitment-lock witness. Null for a penalty or an unknown layout. */
export function parseSettlement(witness: string, argsLen: number): Settlement | null {
  const w = strip(witness);
  if (!w.startsWith(EMPTY_WITNESS) || w.slice(32, 34) === "00" || w.length < 36) return null;
  const htlcLen = argsLen === 58 ? 97 : 85; // 1 + 16 + payment hash (32 or 20) + 20 + 20 + 8
  const htlcs = parseInt(w.slice(34, 36), 16), end = 34 + 2 * (1 + htlcs * htlcLen + 72);
  return w.length >= end + 2 ? { htlcs, script: w.slice(34, end), unlock: parseInt(w.slice(end, end + 2), 16) } : null;
}
/** The settlement script that remains after one side (0xFE first slot, 0xFF second slot) has taken its part. */
export function afterSettlement(s: Settlement): string | null {
  if (s.unlock !== 0xfe && s.unlock !== 0xff) return null;
  const head = s.script.slice(0, -144), a = s.script.slice(-144, -72), b = s.script.slice(-72);
  return head + (s.unlock === 0xfe ? ZERO36 + b : a + ZERO36);
}

export type CloseState =
  | { state: "open" }
  | { state: "returned"; tx: string }
  | { state: "waiting"; tx: string; ready: number; total: number }
  | { state: "claimable"; tx: string; capacity: bigint; tngn: bigint; claim: Claim }
  | { state: "claimed"; tx: string };
interface Claim { outPoint: ccc.OutPoint; output: ccc.CellOutput; data: ccc.Hex; script: string; unlock: number; cellDeps: ccc.CellDep[] }

async function spender(client: ccc.Client, lock: ccc.Script, txHash: string, index: number): Promise<{ tx: ccc.Transaction; hash: string; input: number } | null> {
  for await (const t of client.findTransactions({ script: lock, scriptType: "lock", scriptSearchMode: "exact" }, "desc", 20)) {
    if (!t.isInput) continue;
    const r = await client.getTransaction(t.txHash);
    const input = r?.transaction.inputs.findIndex((i) => strip(i.previousOutput.txHash) === strip(txHash) && Number(i.previousOutput.index) === index) ?? -1;
    if (r && input >= 0) return { tx: r.transaction, hash: t.txHash, input };
  }
  return null;
}
const epochOf = (e: readonly (bigint | number)[] | { integer: bigint; numerator: bigint; denominator: bigint }) => {
  const [i, n, d] = Array.isArray(e) ? (e as bigint[]) : [(e as any).integer, (e as any).numerator, (e as any).denominator];
  return Number(i) + (Number(d) ? Number(n) / Number(d) : 0);
};

/** Where the old channel's money is now, read from CKB only. */
export async function closeState(client: ccc.Client, ch: OldChannel): Promise<CloseState> {
  const op = strip(ch.outpoint), fundTx = "0x" + op.slice(0, 64), fundIdx = Number(ccc.numLeFromBytes("0x" + op.slice(64, 72)));
  const funding = await client.getTransaction(fundTx);
  if (!funding?.transaction.outputs[fundIdx]) throw new Error("The old channel was not found on CKB testnet.");
  const close = await spender(client, funding.transaction.outputs[fundIdx]!.lock, fundTx, fundIdx);
  if (!close) return { state: "open" };
  let out = close.tx.outputs[0]!, data = close.tx.outputsData[0] ?? "0x", txHash = close.hash;
  const args0 = ccc.bytesFrom(out.lock.args);
  if (args0.length !== 57 && args0.length !== 58) return { state: "returned", tx: txHash }; // agreed close: each side was paid directly
  const commitment = out.lock.codeHash;
  const mine = strip(ccc.hashCkb(new ccc.SignerCkbPrivateKey(client, ch.settlement_key).publicKey)).slice(0, 40);
  for (let hop = 0; hop < 130; hop++) {
    const args = ccc.bytesFrom(out.lock.args);
    const next = await spender(client, out.lock, txHash, 0);
    if (!next) {
      const block = await client.getTransaction(txHash);
      if (!block?.blockHash) return { state: "waiting", tx: txHash, ready: 0, total: 1 };
      const [at, tip] = await Promise.all([client.getHeaderByHash(block.blockHash), client.getTipHeader()]);
      const since = ccc.numLeFromBytes(args.slice(20, 28)) & 0xffffffffffffffn;
      const total = Number(since & 0xffffffn) + (Number((since >> 40n) & 0xffffn) ? Number((since >> 24n) & 0xffffn) / Number((since >> 40n) & 0xffffn) : 0);
      return { state: "waiting", tx: txHash, ready: at ? Math.max(0, epochOf(tip.epoch as any) - epochOf(at.epoch as any)) : 0, total };
    }
    const s = parseSettlement(next.tx.witnesses[next.input] ?? "0x", args.length);
    if (!s) throw new Error("The old channel was closed in a way this page cannot read.");
    const rest = afterSettlement(s);
    const cont = next.tx.outputs[0];
    if (!cont || cont.lock.codeHash !== commitment || ccc.bytesFrom(cont.lock.args).length !== args.length) return { state: "claimed", tx: next.hash };
    out = cont; data = next.tx.outputsData[0] ?? "0x"; txHash = next.hash;
    if (!rest) continue; // an in-flight payment was settled; look further
    // The chain must agree with what was read: the remaining script's hash is in the new cell.
    if (strip(ccc.hashCkb("0x" + rest)).slice(0, 40) !== ccc.hexFrom(ccc.bytesFrom(cont.lock.args).slice(36, 56)).slice(2)) throw new Error("The old channel's on-chain data does not add up.");
    const a = rest.slice(-144, -72), b = rest.slice(-72);
    const unlock = a.slice(0, 40) === mine && b === ZERO36 ? 0xfe : b.slice(0, 40) === mine && a === ZERO36 ? 0xff : 0;
    if (unlock && s.htlcs === 0 && !(await spender(client, out.lock, txHash, 0)))
      return { state: "claimable", tx: txHash, capacity: out.capacity, tngn: out.type ? ccc.numLeFromBytes(ccc.bytesFrom(data).slice(0, 16)) : 0n,
        claim: { outPoint: ccc.OutPoint.from({ txHash, index: 0 }), output: out, data: ccc.hexFrom(data), script: rest, unlock, cellDeps: next.tx.cellDeps } };
  }
  throw new Error("Too many steps in the old channel.");
}

/** Builds and signs the claim. The network fee comes out of the claimed CKB, so the phone needs no other money. */
export async function buildClaim(client: ccc.Client, c: Claim, settlementKey: string, to: ccc.Script, feeRate = 2000n): Promise<ccc.Transaction> {
  const tx = ccc.Transaction.from({
    cellDeps: c.cellDeps, // same scripts as the hub's own settlement, so the same dependencies
    inputs: [{ previousOutput: c.outPoint, since: 0 }],
    outputs: [{ lock: to, type: c.output.type, capacity: c.output.capacity }],
    outputsData: [c.data],
  });
  const witness = (sig: string) => `0x${EMPTY_WITNESS}01${c.script}${c.unlock.toString(16)}00${sig}` as ccc.Hex;
  tx.witnesses = [witness("00".repeat(65))];
  const fee = (BigInt(tx.toBytes().length + 4) * feeRate) / 1000n + 1n;
  tx.outputs[0]!.capacity = c.output.capacity - fee;
  if (tx.outputs[0]!.capacity < BigInt(tx.outputs[0]!.occupiedSize + ccc.bytesFrom(c.data).length) * 100_000_000n) throw new Error("Too little CKB is left in the old channel to claim.");
  const bare = tx.clone(); bare.cellDeps = []; // the lock signs the transaction without its dependencies
  tx.witnesses = [witness(strip(await new ccc.SignerCkbPrivateKey(client, settlementKey)._signMessage(bare.hash())))];
  return tx;
}
