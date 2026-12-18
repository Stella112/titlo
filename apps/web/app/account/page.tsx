"use client";
import { useEffect, useState } from "react";
import { BuyerDash } from "@/components/BuyerDash";
import { BuyerNav } from "@/components/BuyerNav";
import { JoyHint } from "@/components/JoyHint";
import { SignIn } from "@/components/SignIn";
import { KIND } from "@/components/Ui";
import { api, buyerToken, type Agreement } from "@/lib/api";
import { findMine, localAgreements, onWallet, savedAddress, signOut, walletError, warmWallet } from "@/lib/wallet";

const PICK = "titlo:asset";
const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

export default function AccountPage() {
  const [addr, setAddr] = useState<string | null>(null);
  const [list, setList] = useState<Agreement[] | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState("");
  const [hi, setHi] = useState("Welcome");
  async function load() {
    const r = await Promise.allSettled(localAgreements().map((id) => api<Agreement>("GET", `/agreements/${id}`, { token: buyerToken(id) ?? undefined })));
    setList(r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])));
    if (r.some((x) => x.status === "rejected" && (x.reason as { code?: string }).code !== "not_found")) setErr("Some agreements could not be loaded. Check your connection and reload.");
  }
  useEffect(() => { setHi(hello()); setPick(localStorage.getItem(PICK) ?? localStorage.getItem("titlo:demo") ?? ""); }, []);
  useEffect(() => { const f = () => setAddr(savedAddress()); f(); load(); warmWallet().catch(() => undefined); return onWallet(f); }, []);
  async function find() {
    setErr(""); setMsg(""); setBusy(true);
    try { const n = await findMine(); await load(); setMsg(n ? `Found ${n} agreement${n === 1 ? "" : "s"} signed with this passkey.` : "No agreement was signed with this passkey yet."); } catch (e) { setErr(walletError(e)); }
    setBusy(false);
  }
  const cur = list?.find((a) => a.id === pick) ?? list?.find((a) => a.acceptance && !a.status.completed) ?? list?.[0];
  const line = !cur ? "Your financed assets will show here." : cur.status.completed ? "This one is paid in full." : cur.status.returned_at ? "This one was returned." : cur.acceptance ? "Here is how close you are to owning it." : "One agreement is waiting for you to accept it.";
  return (
    <main className="wide docked">
      <BuyerNav id={cur?.acceptance ? cur.id : undefined} />
      <h1>{hi}</h1>
      <p className="sub" role={list ? undefined : "status"}>{list ? line : "Loading your assets…"}</p>
      {err && <p className="note bad" role="alert">{err}</p>}
      {list && list.length > 1 && <div className="seg" role="group" aria-label="Choose an asset">{list.map((a, i) => (
        <button key={a.id} aria-pressed={a === cur} onClick={() => { setPick(a.id); localStorage.setItem(PICK, a.id); }}>{KIND[a.assetType] ?? a.assetType} {list.filter((x) => x.assetType === a.assetType).length > 1 ? list.slice(0, i + 1).filter((x) => x.assetType === a.assetType).length : ""}</button>
      ))}</div>}
      {cur && <BuyerDash key={cur.id} a={cur} />}
      {list?.length === 0 && <div className="card"><h2>No assets on this device yet</h2><p>Start a demo, or open the link your lender sent you.</p><a className={addr ? "btn" : "btn secondary"} href="/#demo">Try a demo</a></div>}

      <h2>Account</h2>
      <div className="two">
        {!addr ? (
          <div className="card">
            <h2>Sign in</h2>
            <p>JoyID uses your fingerprint, face or screen lock. There is no password and no seed phrase. If you have no JoyID yet, it makes one in about a minute.</p>
            <SignIn />
          </div>
        ) : (
          <div className="card">
            <div className="row"><span>Signed in with JoyID</span><span className="badge">Testnet wallet</span></div>
            <p className="mono">{addr}</p>
            <div className="grid2">
              <button className="secondary" onClick={() => navigator.clipboard.writeText(addr).then(() => setCopied(true)).catch(() => undefined)}>{copied ? "Copied" : "Copy address"}</button>
              <button className="secondary" onClick={() => signOut()}>Sign out</button>
            </div>
          </div>
        )}
        {addr && <div className="card">
          <h2>Used another phone before?</h2>
          <p className="muted">Sign once with the same passkey to bring your agreements here. Your payment node stays on the old phone unless you <a href="/restore">restore a backup</a>.</p>
          <button className="secondary" disabled={busy} onClick={find}>{busy ? "Waiting for JoyID…" : "Find my agreements"}</button>
          <JoyHint waiting={busy} />
          {msg && <p className="note ok" role="status">{msg}</p>}
        </div>}
      </div>
    </main>
  );
}
