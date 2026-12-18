"use client";
import { useEffect, useState } from "react";
import { api, buyerToken, ckb, money, EXPLORER_TX } from "@/lib/api";
import { forgetBackup, keptBackup, openBackup, readBackup, restoreBackup, type Backup, type OldMoney } from "@/lib/backup";
import type { NodeKeys } from "@/lib/keystore";
import type { CloseState, OldChannel } from "@titlo/ckb";

export default function RestorePage() {
  const [b, setB] = useState<Backup | null>(null);
  const [kept, setKept] = useState(false); // the backup is already on this phone, with money still in an old channel
  const [pass, setPass] = useState("");
  const [ids, setIds] = useState<string[] | null>(null);
  const [old, setOld] = useState<{ keys: NodeKeys; old: OldMoney } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const k = keptBackup(); if (k) { setB(k); setKept(true); } }, []);
  async function pick(f?: File) { setErr(""); setB(null); setKept(false); setIds(null); setOld(null); if (!f) return; try { setB(readBackup(await f.text())); } catch (e) { setErr((e as Error).message); } }
  async function go() {
    setErr(""); setBusy(true);
    try {
      const p = b!.keys.method === "passphrase" ? pass : undefined;
      const r = kept ? { ...(await openBackup(b!, p)), ids: null } : await restoreBackup(b!, p);
      setIds(r.ids); if (r.old) setOld({ keys: r.keys, old: r.old });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Restore a backup</h1>
      {!old && <div className="card">
        {kept ? <p>This phone has a backup with money in an old payment channel. Open it to see where the money is.</p>
          : <label>Backup file<input type="file" accept="application/json,.json" onChange={(e) => pick(e.target.files?.[0])} /></label>}
        {b && <p className="muted">Made {new Date(b.created_at).toLocaleString()}. It opens with {b.keys.method === "prf" ? "the same passkey you used on the old phone" : "your passphrase"}.</p>}
        {b?.keys.method === "passphrase" && <label>Passphrase<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>}
        {!ids && <button disabled={!b || busy || (b.keys.method === "passphrase" && !pass)} onClick={go}>{busy ? "Opening…" : kept ? "Open" : "Restore"}</button>}
        {kept && <button className="secondary" onClick={() => { setB(null); setKept(false); }}>Use another backup file</button>}
        {err && <p className="badge bad" role="alert">{err}</p>}
      </div>}
      {ids && <div className="card" role="status"><p className="badge ok">Restored</p>{ids.map((i) => <a key={i} className="btn secondary" href={`/a/${i}`}>Open agreement {i.slice(0, 10)}…</a>)}</div>}
      {old && old.old.channels.map((c) => <OldChannelCard key={c.channel_id} ch={c} agreement={old.old.agreement_id} keys={old.keys} />)}
      {ids && !old && <p className="muted">This backup was made before a payment channel was open, so it cannot bring back money from one.</p>}
    </main>
  );
}

function OldChannelCard({ ch, agreement, keys }: { ch: OldChannel; agreement: string; keys: NodeKeys }) {
  const [s, setS] = useState<CloseState | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const hex = (b: Uint8Array) => "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  const check = async () => { const { ccc, closeState } = await import("@titlo/ckb"); const x = await closeState(new ccc.ClientPublicTestnet(), ch); setS(x); if (x.state === "claimed" || x.state === "returned") forgetBackup(); };
  useEffect(() => {
    const f = () => check().catch((e) => setErr(e.message));
    f(); const t = setInterval(f, 30_000); return () => clearInterval(t);
  }, [ch.channel_id]);
  async function run(label: string, f: () => Promise<void>) { setErr(""); setBusy(label); try { await f(); } catch (e) { setErr((e as Error).message); } setBusy(""); }
  const close = () => run("Asking the hub to close it…", async () => {
    const { ccc, closeMessage } = await import("@titlo/ckb");
    const at = new Date().toISOString();
    const sig = await new ccc.SignerCkbPrivateKey(new ccc.ClientPublicTestnet(), hex(keys.fiber)).signMessage(closeMessage(agreement, ch.channel_id, at));
    await api("POST", `/agreements/${agreement}/channel/close`, { token: buyerToken(agreement) ?? undefined, body: { channel_id: ch.channel_id, at, signature: sig.signature } });
    setAsked(true);
  });
  const claim = () => run("Sending the claim to CKB testnet…", async () => {
    if (s?.state !== "claimable") return;
    const { ccc, buildClaim } = await import("@titlo/ckb");
    const client = new ccc.ClientPublicTestnet();
    const to = (await new ccc.SignerCkbPrivateKey(client, hex(keys.ckb)).getRecommendedAddressObj()).script;
    const h = await client.sendTransaction(await buildClaim(client, s.claim, ch.settlement_key, to));
    setDone(h); forgetBackup();
  });
  const hours = s?.state === "waiting" ? Math.max(0, (s.total - s.ready) * 4) : 0;
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Money in your old payment channel</h2>
      {!s && !err && <p className="muted">Looking on CKB…</p>}
      {s?.state === "open" && !asked && <>
        <p>The channel is still open. Use this only if the old phone is lost: the channel closes for good, and the money takes about 4 hours to free up.</p>
        <button disabled={!!busy} onClick={close}>{busy || "Close the old channel"}</button></>}
      {s?.state === "open" && asked && <p role="status">The hub is closing the channel. This takes a minute or two to show on CKB.</p>}
      {s?.state === "waiting" && <p role="status"><span className="badge testnet">Recovery pending</span> {hours > 0.05 ? `The channel is closed. Your money is locked on CKB for about ${hours < 1 ? `${Math.ceil(hours * 60)} more minutes` : `${hours.toFixed(1)} more hours`}.` : "The waiting time is over. The hub takes its side first, then you can claim yours."} You can close this page and come back to it on this phone.</p>}
      {s?.state === "claimable" && !done && <>
        <div className="row"><span>Yours</span><span>{ch.currency === "tNGN" ? `${money(s.tngn, "tNGN")} and ${ckb(s.capacity)}` : ckb(s.capacity)}</span></div>
        <button disabled={!!busy} onClick={claim}>{busy || "Claim it"}</button></>}
      {s?.state === "claimed" && !done && <p className="badge ok">This channel&apos;s money has been claimed.</p>}
      {s?.state === "returned" && <p className="badge ok">The channel was closed by agreement, and your part went straight to your payment key.</p>}
      {done && <p role="status"><span className="badge ok">Claim sent</span> It goes to your payment key, and you can open a new channel with it. <a href={EXPLORER_TX + done} target="_blank" rel="noreferrer">See it on CKB</a></p>}
      {s && "tx" in s && !done && <a href={EXPLORER_TX + s.tx} target="_blank" rel="noreferrer">See it on CKB</a>}
      {err && <p className="badge bad" role="alert">{err}</p>}
    </div>
  );
}
