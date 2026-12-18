// Opening the channel with money from the buyer's own JoyID wallet (fiber v0.10.1 docs/external-funding.md).
// The wallet signs in a separate tab: JoyID needs a popup, which this isolated page cannot open.
import type { FiberNode, UdtScript } from "./fiber";
import { hex } from "./fiber";

/** kind "fund": tx is the node's JSON-RPC transaction. kind "deposit": tx is CCC's own JSON. */
export interface SignRequest { kind: "fund" | "deposit" | "release"; tx: unknown; address: string; amount: string; currency: string; expires: number }
export const signKey = (id: string) => `titlo:sign:${id}`;
export const signedKey = (id: string) => `titlo:signed:${id}`;

const transformers = async () => (await import("@ckb-ccc/core/advanced")).cccA.JsonRpcTransformers;

/** Asks the node for the funding transaction. Returns the channel id, which names the signing request. */
export async function requestFunding(node: FiberNode, hubPubkey: string, address: string, amount: bigint, currency: string, udt?: UdtScript) {
  const { ccc } = await import("@ckb-ccc/core");
  const client = new ccc.ClientPublicTestnet();
  const lock = (await ccc.Address.fromString(address, client)).script;
  const T = await transformers();
  const joy = await client.getKnownScript(ccc.KnownScript.JoyId);
  const isJoy = lock.codeHash === joy.codeHash;
  const deps = isJoy ? await client.getCellDeps(joy.cellDeps) : [];
  const info = await node.invokeCommand("node_info", []);
  const r = await node.invokeCommand("open_channel_with_external_funding", [{
    pubkey: hubPubkey, funding_amount: hex(amount), ...(udt ? { funding_udt_type_script: udt } : {}),
    // On close the money goes to this phone's payment key, which is in the backup.
    shutdown_script: info.default_funding_lock_script,
    funding_lock_script: T.scriptFrom(lock), ...(deps.length ? { funding_lock_script_cell_deps: deps.map((d) => T.cellDepFrom(d)) } : {}),
    funding_fee_rate: hex(3000n), // a passkey signature is larger than the node expects
  }]);
  const req: SignRequest = { kind: "fund", tx: r.unsigned_funding_tx, address, amount: amount.toString(), currency, expires: Date.now() + 280_000 };
  localStorage.setItem(signKey(r.channel_id), JSON.stringify(req));
  return { channelId: r.channel_id as string, tx: r.unsigned_funding_tx };
}

/** Hands a transaction to the signing tab and waits for the signed one. */
export async function signInTab(req: SignRequest, id: string, stop: () => boolean): Promise<unknown> {
  localStorage.setItem(signKey(id), JSON.stringify(req));
  try {
    while (Date.now() < req.expires) {
      if (stop()) throw new Error("Cancelled.");
      const s = localStorage.getItem(signedKey(id));
      if (s) return JSON.parse(s);
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("Not signed in time. Try again.");
  } finally { localStorage.removeItem(signKey(id)); localStorage.removeItem(signedKey(id)); }
}

/** Waits for the signing tab, then submits. Only signatures may differ from what the node built. */
export async function submitWhenSigned(node: FiberNode, channelId: string, unsigned: any, stop: () => boolean) {
  try {
    for (let i = 0; i < 280; i++) {
      if (stop()) throw new Error("Cancelled.");
      const s = localStorage.getItem(signedKey(channelId));
      if (s) {
        const T = await transformers(), signed = T.transactionTo(JSON.parse(s));
        if (signed.hash() !== T.transactionTo(unsigned).hash()) throw new Error("The wallet changed the transaction, so it was not sent.");
        return await node.invokeCommand("submit_signed_funding_tx", [{ channel_id: channelId, signed_funding_tx: { ...unsigned, witnesses: signed.witnesses } }]);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("Not signed in time. Try again.");
  } catch (e) {
    await node.invokeCommand("abandon_channel", [{ channel_id: channelId }]).catch(() => undefined);
    throw e;
  } finally { localStorage.removeItem(signKey(channelId)); localStorage.removeItem(signedKey(channelId)); }
}
