import { ccc } from "@ckb-ccc/core";
import { verifyRecordSig } from "./chain";
import { decodeRecord, recordPrefix, type LenderBody } from "./records";

/**
 * Titlo's register of approved lenders (CKB testnet). One live cell per approved lender, owned and signed by the
 * registrar's key, which the API server does not have. Approval ends when the registrar spends the cell, so a check
 * looks for a live cell and needs no Titlo server. It says who the registrar approved, nothing about a licence.
 */
export const REGISTRAR_PUBKEY: string = "0x021525acd88db00b20951cf928d105957699f4a632769944fa880435136b381a2d";
export interface Approval { name: string; since: string; tx: string; lender_node_pubkey: string }
export type LenderCheck = { approved: true; approval: Approval } | { approved: false; reason: string };

export async function registrarLock(client: ccc.Client, pubkey = REGISTRAR_PUBKEY) {
  return (await new ccc.SignerCkbPublicKey(client, pubkey).getRecommendedAddressObj()).script;
}
export async function* approvals(client: ccc.Client, pubkey = REGISTRAR_PUBKEY) {
  for await (const c of client.findCells({ script: await registrarLock(client, pubkey), scriptType: "lock", scriptSearchMode: "exact", filter: { outputData: recordPrefix("lender"), outputDataSearchMode: "prefix" }, withData: true })) {
    const d = decodeRecord(c.outputData);
    if (d?.kind === "lender" && (await verifyRecordSig("lender", d.record, pubkey))) yield { body: d.record as unknown as LenderBody, outPoint: c.outPoint };
  }
}
/** Is this lender approved now? Give the Fiber node key as well where it is known: both must match. Throws if CKB cannot be read. */
export async function checkLender(client: ccc.Client, lenderPubkey: string, nodePubkey?: string, registrar = REGISTRAR_PUBKEY): Promise<LenderCheck> {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  for await (const { body, outPoint } of approvals(client, registrar)) {
    if (!same(body.lender_pubkey, lenderPubkey)) continue;
    if (nodePubkey && !same(body.lender_node_pubkey, nodePubkey)) return { approved: false, reason: "the payment node is not the one this lender registered" };
    return { approved: true, approval: { name: body.name, since: body.at, tx: outPoint.txHash, lender_node_pubkey: body.lender_node_pubkey } };
  }
  return { approved: false, reason: "this lender is not on Titlo's register" };
}
