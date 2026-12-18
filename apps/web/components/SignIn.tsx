"use client";
import { useEffect, useState } from "react";
import { JoyHint } from "@/components/JoyHint";
import { onWallet, savedAddress, signIn, walletError, warmWallet } from "@/lib/wallet";

/** The JoyID button. Once signed in it becomes a link to the buyer's agreements. */
export function SignIn({ secondary }: { secondary?: boolean }) {
  const [addr, setAddr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { const f = () => setAddr(savedAddress()); f(); warmWallet().catch(() => undefined); return onWallet(f); }, []);
  async function go() { setErr(""); setBusy(true); try { await signIn(); location.assign("/account"); } catch (e) { setErr(walletError(e)); } setBusy(false); }
  return (
    <>
      {addr ? <a className={`btn ${secondary ? "secondary" : ""}`} href="/account">My agreements</a>
        : <button className={secondary ? "secondary" : undefined} onClick={go} disabled={busy}>{busy ? "Waiting for JoyID…" : "Sign in with JoyID"}</button>}
      <JoyHint waiting={busy} />
      {err && <p className="note bad" role="alert">{err}</p>}
    </>
  );
}
