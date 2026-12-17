import { ccc } from "@ckb-ccc/core";
import { decodeRecord, encodeRecord, signingMessage, type BodyByKind, type RecordKind, type Signed } from "./records.js";

export const EXPLORER = "https://testnet.explorer.nervos.org/transaction/";

export function testnetClient() {
  return new ccc.ClientPublicTestnet();
}

/** Sign a record body with the lender's CKB key (CCC signMessage). */
export async function signRecord<K extends RecordKind>(signer: ccc.Signer, kind: K, body: BodyByKind[K]): Promise<Signed<K>> {
  const s = await signer.signMessage(signingMessage(kind, body));
  return { ...body, lender_sig: { signature: s.signature, identity: s.identity, signType: s.signType } };
}

/** Verify a record's lender signature and that it was made by `expectedPubkey`. */
export async function verifyRecordSig(kind: RecordKind, rec: Signed<RecordKind>, expectedPubkey: string): Promise<boolean> {
  const { lender_sig, ...body } = rec as Signed<RecordKind> & Record<string, unknown>;
  if (!lender_sig || lender_sig.identity.toLowerCase() !== expectedPubkey.toLowerCase()) return false;
  const sig = new ccc.Signature(lender_sig.signature, lender_sig.identity, lender_sig.signType as ccc.SignerSignType);
  try { return await ccc.Signer.verifyMessage(signingMessage(kind, body), sig); } catch { return false; }
}

export interface WriteResult { txHash: `0x${string}`; outPoint: string; capacityCkb: string; explorer: string }

/** Write one signed record as a data cell owned by the signer's lock, then wait until committed. */
export async function writeRecord<K extends RecordKind>(signer: ccc.Signer, kind: K, body: BodyByKind[K], opts: { waitMs?: number } = {}): Promise<WriteResult & { record: Signed<K> }> {
  const record = await signRecord(signer, kind, body);
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = ccc.Transaction.from({ outputs: [{ lock }], outputsData: [encodeRecord(kind, record)] });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);
  const txHash = (await signer.sendTransaction(tx)) as `0x${string}`;
  await waitCommitted(signer.client, txHash, opts.waitMs ?? 180_000);
  return { txHash, outPoint: `${txHash}:0`, capacityCkb: ccc.fixedPointToString(tx.outputs[0]!.capacity), explorer: EXPLORER + txHash, record };
}

export async function waitCommitted(client: ccc.Client, txHash: string, timeoutMs: number) {
  const t0 = Date.now();
  for (;;) {
    const r = await client.getTransaction(txHash);
    if (r?.status === "committed") return r;
    if (r?.status === "rejected") throw new Error(`tx ${txHash} rejected: ${r.reason ?? ""}`);
    if (Date.now() - t0 > timeoutMs) throw new Error(`tx ${txHash} not committed after ${timeoutMs} ms (status ${r?.status})`);
    await new Promise((res) => setTimeout(res, 3000));
  }
}

export interface ReadResult { txHash: string; status: string; blockNumber: string | null; kind: RecordKind; record: Signed<RecordKind>; sigValid: boolean; signer: string }

/** Read a Titlo record back from chain by tx hash (output 0) and verify its lender signature. */
export async function readRecord(client: ccc.Client, txHash: string, expectedPubkey?: string): Promise<ReadResult | null> {
  const r = await client.getTransaction(txHash);
  if (!r) return null;
  const data = r.transaction.outputsData[0];
  const d = data ? decodeRecord(data) : null;
  if (!d) return null;
  const signer = d.record.lender_sig?.identity ?? "";
  return {
    txHash, status: r.status, blockNumber: r.blockNumber !== undefined ? r.blockNumber.toString() : null,
    kind: d.kind, record: d.record, signer,
    sigValid: await verifyRecordSig(d.kind, d.record, expectedPubkey ?? signer),
  };
}
