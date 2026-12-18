"use client";
import { useEffect, useState } from "react";
import { JoyHint } from "@/components/JoyHint";
import { SignIn } from "@/components/SignIn";
import { api, buyerToken, money, type Agreement } from "@/lib/api";
import { findMine, localAgreements, onWallet, savedAddress, signOut, walletError, warmWallet } from "@/lib/wallet";

const state = (a: Agreement) => a.status.returned_at ? "Returned" : a.status.completed ? "Paid in full" : !a.acceptance ? "Waiting for you to accept" : a.status.protected ? "Protected" : "Active";

export default function AccountPage() {
  const [addr, setAddr] = useState<string | null>(null);
  const [list, setList] = useState<Agreement[] | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [copied, setCopied] = useState(false);
  async function load() {
    const r = await Promise.allSettled(localAgreements().map((id) => api<Agreement>("GET", `/agreements/${id}`, { token: buyerToken(id) ?? undefined })));
    setList(r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])));
    if (r.some((x) => x.status === "rejected" && (x.reason as { code?: string }).code !== "not_found")) setErr("Some agreements could not be loaded. Check your connection and reload.");
  }
  useEffect(() => { const f = () => setAddr(savedAddress()); f(); load(); warmWallet().catch(() => undefined); return onWallet(f); }, []);
  async function find() {
    setErr(""); setMsg(""); setBusy(true);
    try { const n = await findMine(); await load(); setMsg(n ? `Found ${n} agreement${n === 1 ? "" : "s"} signed with this passkey.` : "No agreement was signed with this passkey yet."); } catch (e) { setErr(walletError(e)); }
    setBusy(false);
  }
  return (
    <main>
      <h1>My agreements</h1>
      {!addr ? (
        <div className="card">
          <h2>Sign in</h2>
          <p>JoyID uses your fingerprint, face or screen lock. There is no password and no seed phrase. If you have no JoyID yet, it makes one in about a minute.</p>
          <SignIn />
        </div>
      ) : (
        <div className="card">
          <div className="row"><span>Signed in with JoyID</span><span className="badge ok">Testnet wallet</span></div>
          <p className="mono">{addr}</p>
          <div className="grid2">
            <button className="secondary" onClick={() => navigator.clipboard.writeText(addr).then(() => setCopied(true)).catch(() => undefined)}>{copied ? "Copied" : "Copy address"}</button>
            <button className="secondary" onClick={() => signOut()}>Sign out</button>
          </div>
        </div>
      )}
      {list === null && <p className="muted" role="status">Loading…</p>}
      {list?.map((a) => {
        const pct = Math.min(100, Number((BigInt(a.status.total_paid) * 1000n) / BigInt(a.hpPrice)) / 10);
        return (
          <a className="card link" key={a.id} href={a.acceptance ? `/a/${a.id}/pay` : `/a/${a.id}`}>
            <div className="row"><b>{a.assetDescription}</b><span className={`badge ${a.status.protected || a.status.completed ? "ok" : ""}`}>{state(a)}</span></div>
            <div className="bar"><i style={{ width: `${pct}%` }} /></div>
            <p className="muted">{money(a.status.total_paid, a.currency)} of {money(a.hpPrice, a.currency)}</p>
          </a>
        );
      })}
      {list?.length === 0 && <div className="card"><h2>No agreements on this device</h2><p>Start a demo, or open the link your lender sent you.</p><a className={addr ? "btn" : "btn secondary"} href="/#demo">Try a demo</a></div>}
      {addr && <div className="card">
        <h2>Used another phone before?</h2>
        <p className="muted">Sign once with the same passkey to bring your agreements here. Your payment node stays on the old phone unless you <a href="/restore">restore a backup</a>.</p>
        <button className="secondary" disabled={busy} onClick={find}>{busy ? "Waiting for JoyID…" : "Find my agreements"}</button>
        <JoyHint waiting={busy} />
      </div>}
      {msg && <p className="note ok" role="status">{msg}</p>}
      {err && <p className="note bad" role="alert">{err}</p>}
    </main>
  );
}
