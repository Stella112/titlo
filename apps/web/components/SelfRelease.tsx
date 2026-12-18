"use client";
// Lock v3 (C29): everything is paid but the lender has not released the title. The buyer starts the release, waits out the
// challenge window and finishes it, using CKB directly. Titlo's server is asked for nothing beyond public cell references.
import { useEffect, useRef, useState } from "react";
import { api, EXPLORER_TX } from "@/lib/api";
import { signInTab } from "@/lib/joyfund";
import { hex32 } from "@/lib/hex32";

type T = { spore_id: string; held_by: string; lock_version?: number; lock_code_hash: string | null; lock_code_tx: string | null; deposit_out_point?: { txHash: `0x${string}`; index: number } } | null;
type S = import("@titlo/ckb").TitleState;

export function SelfRelease(p: { id: string; buyerAddress: string; deposit: string; currency?: string; link: () => Promise<string | null>; payKey: () => Uint8Array | null; log: (s: string) => void; signCard: (id: string, cancel: () => void) => React.ReactNode }) {
  const [t, setT] = useState<T>(null);
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [done, setDone] = useState(""), [sid, setSid] = useState("");
  const stop = useRef(false);
  const load = async () => {
    const o = await api<{ title: T }>("GET", `/agreements/${p.id}/onchain`);
    setT(o.title);
    if (!o.title || o.title.lock_version !== 3 || !o.title.lock_code_hash || !o.title.lock_code_tx) return null;
    const k = await import("@titlo/ckb");
    const st = await k.titleState(k.testnetClient(), dep(o.title), o.title.spore_id, (await k.ccc.Address.fromString(p.buyerAddress, k.testnetClient())).script.hash());
    setS(st); return { t: o.title, st };
  };
  const dep = (x: NonNullable<T>) => ({ txHash: x.lock_code_tx as `0x${string}`, index: 0, codeHash: x.lock_code_hash as `0x${string}`, hashType: "data2" as const });
  useEffect(() => { load().catch(() => undefined); const i = setInterval(() => load().catch(() => undefined), 20_000); return () => clearInterval(i); }, [p.id]);
  if (!t || t.lock_version !== 3 || !s || s.state === "elsewhere") return null;
  // The lender normally releases within a minute of the last payment. Offer this only when that has not happened.
  if (s.state === "held") {
    const k = `titlo:release-wait:${p.id.toLowerCase()}`, since = Number(localStorage.getItem(k)) || Date.now();
    if (!localStorage.getItem(k)) localStorage.setItem(k, String(since));
    if (Date.now() - since < 180_000) return null;
  }
  if (s.state === "buyer") return done ? <p className="badge ok" role="status">{done}</p> : null;

  async function start() {
    setErr("");
    try {
      const link = await p.link(); if (!link) throw new Error("Your final receipt is not on this phone.");
      const k = await import("@titlo/ckb"), client = k.testnetClient();
      const { script } = await k.ccc.Address.fromString(p.buyerAddress, client);
      const me = new k.ccc.SignerCkbScriptReadonly(client, script);
      if ((await me.getBalance()) < 200n * 100_000_000n) { // a new JoyID wallet holds no CKB to pay the network fee with
        const pk = p.payKey(); if (!pk) throw new Error("Unlock your payment node first: it pays the small network fee.");
        setBusy("Moving 300 testnet CKB to your JoyID wallet for the network fee…");
        const from = new k.ccc.SignerCkbPrivateKey(client, k.ccc.hexFrom(pk));
        const tx = k.ccc.Transaction.from({ outputs: [{ lock: script, capacity: 300n * 100_000_000n }] });
        await tx.completeInputsByCapacity(from); await tx.completeFeeBy(from);
        await k.waitCommitted(client, await from.sendTransaction(tx), 180_000);
      }
      const x = t!, g = { deployment: dep(x), sporeId: x.spore_id, depositOutPoint: x.deposit_out_point! };
      const tx = await k.buildStart(me, g, link as `0x${string}`, 4000n); // room for a passkey signature
      const id = hex32(); stop.current = false; setSid(id); setBusy("Waiting for your JoyID signature…");
      const signed = await signInTab({ kind: "release", tx: JSON.parse(tx.stringify()), address: p.buyerAddress, amount: p.deposit, currency: p.currency ?? "CKB", expires: Date.now() + 280_000 }, id, () => stop.current);
      setSid(""); setBusy("Sending it to CKB testnet…");
      const h = await client.sendTransaction(k.ccc.Transaction.from(signed as never));
      p.log(`title release started ${h}`);
      await k.waitCommitted(client, h, 180_000); await load();
    } catch (e) { setErr((e as Error).message); }
    setSid(""); setBusy("");
  }
  async function finish() {
    setErr(""); setBusy("Finishing on CKB testnet…");
    try {
      const k = await import("@titlo/ckb"), client = k.testnetClient(), x = t!;
      const { script } = await k.ccc.Address.fromString(p.buyerAddress, client);
      const h = await client.sendTransaction(await k.buildFinish(client, { deployment: dep(x), sporeId: x.spore_id, depositOutPoint: s!.depositOutPoint! }, script));
      await k.waitCommitted(client, h, 180_000);
      p.log(`title and deposit released to the buyer ${h}`); setDone("The title record and deposit are yours."); await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Lender not answering?</h2>
      {s.state === "held" ? <>
        <p>You have paid everything, so you can release the title record and deposit yourself. The lender then has {s.windowBlocks} CKB blocks (about {Math.round((s.windowBlocks ?? 0) * 10 / 60)} minutes on this testnet) to object, and can only do so by publishing a signed record of unpaid days.</p>
        <button disabled={!!busy} onClick={start}>{busy || "Start the release"}</button>
        {sid && p.signCard(sid, () => { stop.current = true; })}
      </> : <>
        <p>{s.blocksLeft ? `Release started. ${s.blocksLeft} CKB blocks left for the lender to object.` : "The waiting time is over and the lender did not object."}</p>
        <button disabled={!!busy || !!s.blocksLeft} onClick={finish}>{busy || "Finish: move both to my wallet"}</button>
      </>}
      {err && <p className="badge bad" role="alert">{err}</p>}
      <a className="muted" href={EXPLORER_TX + t.lock_code_tx} target="_blank" rel="noreferrer">The lock's code on CKB</a>
    </div>
  );
}
