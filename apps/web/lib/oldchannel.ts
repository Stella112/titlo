// Reads, on this phone only, the one key per payment channel that can claim the buyer's side after a close.
// It goes into the encrypted backup. It cannot publish an old channel state (see packages/ckb/src/recovery.ts).
import type { OldChannel } from "@titlo/ckb";
import type { FiberNode } from "./fiber";

const toBytes = (v: unknown) => (v instanceof Uint8Array ? v : Array.isArray(v) ? Uint8Array.from(v as number[]) : v instanceof ArrayBuffer ? new Uint8Array(v) : null);
const hex = (b: Uint8Array) => "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Stored channel states (key: 0x00 then the channel id) from the browser node's own database. */
async function channelStates(): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  for (const { name } of await indexedDB.databases()) {
    if (!name?.includes("titlo-buyer")) continue;
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try {
      for (const store of Array.from(db.objectStoreNames)) await new Promise<void>((ok, no) => {
        const r = db.transaction(store, "readonly").objectStore(store).openCursor();
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const c = r.result; if (!c) return ok();
          const rec = c.value as { key?: unknown; value?: unknown };
          const k = toBytes(rec?.key ?? c.key), v = toBytes(rec?.value ?? c.value);
          if (k?.length === 33 && k[0] === 0 && v) out.set(hex(k.slice(1)), v);
          c.continue();
        };
      });
    } finally { db.close(); }
  }
  return out;
}

export async function channelsForBackup(node: FiberNode, hubPubkey: string): Promise<OldChannel[]> {
  const { settlementKeyFromState } = await import("@titlo/ckb");
  const { channels } = await node.invokeCommand("list_channels", [{ pubkey: hubPubkey }]);
  const open = (channels as any[]).filter((c) => c.channel_outpoint);
  if (!open.length) return [];
  const states = await channelStates(), out: OldChannel[] = [];
  for (const c of open) {
    const s = states.get(String(c.channel_id).toLowerCase()), key = s && settlementKeyFromState(s);
    if (!key) throw new Error("The key of your open payment channel could not be read, so a backup would not cover its money. Nothing was saved.");
    out.push({ channel_id: c.channel_id, outpoint: c.channel_outpoint, settlement_key: key, currency: c.funding_udt_type_script ? "tNGN" : "CKB" });
  }
  return out;
}
