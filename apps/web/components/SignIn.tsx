"use client";
import { useEffect, useState } from "react";
import { JoyHint } from "@/components/JoyHint";
import { onWallet, savedAddress, signIn, walletError, warmWallet } from "@/lib/wallet";

/** The JoyID button. Once signed in it becomes a link to the buyer's agreements. */
export function SignIn({ secondary, dark }: { secondary?: boolean; dark?: boolean }) {
  const [addr, setAddr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { const f = () => setAddr(savedAddress()); f(); warmWallet().catch(() => undefined); return onWallet(f); }, []);
  async function go() { setErr(""); setBusy(true); try { await signIn(); location.assign("/account"); } catch (e) { setErr(walletError(e)); } setBusy(false); }
  const look = secondary ? "secondary" : dark ? "dark" : "";
  return (
    <>
      {addr ? <a className={`btn ${look}`} href="/account">My agreements</a>
        : <button className={look} onClick={go} disabled={busy}>{busy ? "Waiting for JoyID…" : "Sign in with JoyID"}</button>}
      <JoyHint waiting={busy} />
      {err && <p className="note bad" role="alert">{err}</p>}
    </>
  );
}
