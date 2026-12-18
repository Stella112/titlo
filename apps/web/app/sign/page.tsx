"use client";
import { useEffect, useState } from "react";
import { money } from "@/lib/api";
import { joySigner } from "@/lib/joyid";
import { signKey, signedKey, type SignRequest } from "@/lib/joyfund";

export default function SignPage() {
  const [id, setId] = useState("");
  const [r, setR] = useState<SignRequest | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const h = location.hash.slice(1), s = /^0x[0-9a-f]{64}$/i.test(h) ? localStorage.getItem(signKey(h)) : null;
    setId(h); if (s) setR(JSON.parse(s)); else setErr("There is nothing to sign here. Go back to the payment page and start again.");
  }, []);
  async function sign() {
    setErr(""); setBusy(true);
    try {
      if (Date.now() > r!.expires) throw new Error("This request has run out. Start again on the payment page.");
      const [{ ccc }, { cccA }] = await Promise.all([import("@ckb-ccc/core"), import("@ckb-ccc/core/advanced")]);
      const T = cccA.JsonRpcTransformers, fund = r!.kind === "fund";
      const tx = fund ? T.transactionTo(r!.tx as never) : ccc.Transaction.from(r!.tx as never), before = tx.hash();
      const signer = await joySigner();
      await signer.connect();
      if ((await signer.getRecommendedAddress()) !== r!.address) throw new Error("This JoyID account is not the one that accepted the agreement.");
      const signed = await signer.signTransaction(tx);
      if (fund && signed.hash() !== before) throw new Error("This JoyID account needs a different kind of signature that channels do not support. Use the automatic funding instead.");
      localStorage.setItem(signedKey(id), fund ? JSON.stringify(T.transactionFrom(signed)) : signed.stringify());
      setMsg("Signed. You can close this tab and go back to the payment page.");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>{r?.kind === "release" ? "Release your title and deposit" : r?.kind === "deposit" ? "Release your deposit" : "Fund your payment channel"}</h1>
      {r && !msg && <div className="card">
        <div className="row"><span>{r.kind !== "fund" ? "Comes back to you" : "Goes into your channel"}</span><span>{money(r.amount, r.currency)}</span></div>
        <p className="muted">{r.kind === "release" ? "You have paid everything. This starts the waiting time; after it, the title record and deposit move to your JoyID wallet." : r.kind === "deposit" ? "Your deposit returns to your JoyID wallet and the title record goes back to the lender. The lender signs too." : "It comes from your own JoyID wallet, with some testnet CKB to keep the channel on CKB. It stays yours until you pay with it."}</p>
        <button disabled={busy} onClick={sign}>{busy ? "Waiting for JoyID…" : "Sign with JoyID"}</button>
      </div>}
      {msg && <p className="badge ok" role="status">{msg}</p>}
      {err && <p className="badge bad" role="alert">{err}</p>}
    </main>
  );
}
