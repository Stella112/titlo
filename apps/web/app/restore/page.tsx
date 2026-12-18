"use client";
import { useState } from "react";
import { readBackup, restoreBackup, type Backup } from "@/lib/backup";

export default function RestorePage() {
  const [b, setB] = useState<Backup | null>(null);
  const [pass, setPass] = useState("");
  const [ids, setIds] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function pick(f?: File) { setErr(""); setB(null); setIds(null); if (!f) return; try { setB(readBackup(await f.text())); } catch (e) { setErr((e as Error).message); } }
  async function go() { setErr(""); setBusy(true); try { setIds(await restoreBackup(b!, b!.keys.method === "passphrase" ? pass : undefined)); } catch (e) { setErr((e as Error).message); } setBusy(false); }
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Restore a backup</h1>
      <div className="card">
        <label>Backup file<input type="file" accept="application/json,.json" onChange={(e) => pick(e.target.files?.[0])} /></label>
        {b && <p className="muted">Made {new Date(b.created_at).toLocaleString()}. It opens with {b.keys.method === "prf" ? "the same passkey you used on the old phone" : "your passphrase"}.</p>}
        {b?.keys.method === "passphrase" && <label>Passphrase<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>}
        <button disabled={!b || busy || (b.keys.method === "passphrase" && !pass)} onClick={go}>{busy ? "Opening…" : "Restore"}</button>
        {err && <p className="badge bad" role="alert">{err}</p>}
        {ids && <div role="status"><p className="badge ok">Restored</p>{ids.map((i) => <a key={i} className="btn secondary" href={`/a/${i}`}>Open agreement {i.slice(0, 10)}…</a>)}</div>}
      </div>
      <p className="muted">This brings back your agreements, receipts and payment key. It does not bring back the money in an old payment channel: that channel has to be closed with the hub first, and this demo does not do that yet. A relative or agent can keep paying for you meanwhile.</p>
    </main>
  );
}
