"use client";
import { use, useEffect, useState } from "react";
import { BuyerNav } from "@/components/BuyerNav";
import { JoyHint } from "@/components/JoyHint";
import { LenderBadge } from "@/components/LenderBadge";
import { TitleCard } from "@/components/TitleCard";
import { api, buyerToken, ckb, money, EXPLORER_TX, type Agreement } from "@/lib/api";
import { prefetchFiber } from "@/lib/fiber";
import { onWallet, savedAddress, shortAddress, signIn, walletError, warmWallet } from "@/lib/wallet";

export default function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [a, setA] = useState<Agreement | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = () => api<Agreement>("GET", `/agreements/${id}`, { token: buyerToken(id) ?? undefined }).then(setA).catch((e) => setErr(e.message));
  const [addr, setAddr] = useState<string | null>(null);
  useEffect(() => { const f = () => setAddr(savedAddress()); f(); warmWallet().catch(() => undefined); return onWallet(f); }, []);
  useEffect(() => {
    setToken(buyerToken(id));
    load();
    api<{ message: string }>("GET", `/agreements/${id}/acceptance-message`).then((m) => setMessage(m.message)).catch(() => undefined);
    prefetchFiber(); // start downloading the browser Fiber node while the buyer reads the contract
  }, [id]);

  async function acceptWithJoyId() {
    setErr(""); setBusy("Opening JoyID…");
    try {
      const signer = await signIn();
      const address = await signer.getRecommendedAddress();
      setBusy("Sign the agreement in JoyID…");
      const sig = await signer.signMessage(message);
      setBusy("Recording acceptance on CKB testnet (≈30 s)…");
      await api("POST", `/agreements/${id}/accept`, { token: token!, body: { address, signature: sig.signature, identity: sig.identity, sign_type: sig.signType } });
      await load();
    } catch (e) { setErr(walletError(e)); }
    setBusy("");
  }

  if (err && !a) return <main><h1>We can't open this agreement</h1><p className="note bad" role="alert">{/validation|not found|unknown/i.test(err) ? "This link is not a Titlo agreement, or part of it is missing. Ask for the link again." : err}</p><a className="btn" href="/account">My assets</a></main>;
  if (!a) return <main><p className="muted">Loading agreement…</p></main>;
  const st = a.status;
  const pct = Math.min(100, Number((BigInt(st.total_paid) * 1000n) / BigInt(a.hpPrice)) / 10);
  const thr = (a.threshold.num / a.threshold.den) * 100;
  const extra = BigInt(a.hpPrice) - BigInt(a.cashPrice);
  return (
    <main className="docked">
      <BuyerNav id={a.acceptance ? id : undefined} />
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">{a.currency === "tNGN" ? "Amounts in tNGN (testnet), not redeemable" : "Amounts in testnet CKB"}</span></div>
      <h1>{a.assetDescription}</h1>
      <p className="muted">Hire-purchase agreement · {a.assetType}</p>

      <div className="card">
        <div className="row"><span>Cash price</span><span>{money(a.cashPrice, a.currency)}</span></div>
        <div className="row"><span>Hire-purchase price</span><span>{money(a.hpPrice, a.currency)}</span></div>
        <div className="row"><span>Cost of paying in instalments</span><span>{money(extra, a.currency)}</span></div>
        <div className="row"><span>Deposit</span><span>{money(a.deposit, a.currency)}</span></div>
        <div className="row"><span>Instalments</span><span>{a.n} days × {money(a.unitPrice, a.currency)}</span></div>
        <div className="row"><span>Protected after</span><span>{a.threshold.num}/{a.threshold.den} of the price paid</span></div>
      </div>

      <LenderBadge lenderKey={a.lenderCkbPubkey} />
      <TitleCard id={id} />
      <div className="card">
        <h2 style={{ marginTop: 0 }}>In plain words</h2>
        <p>You pay {money(a.unitPrice, a.currency)} for each day of use. Every payment gives you a receipt to keep, and anyone you share it with can check against the agreement recorded on CKB. Once you have paid {a.threshold.num}/{a.threshold.den} of the total, the app shows <b>Protected</b>{a.assetType === "bike" || a.assetType === "car" ? ": under section 9 of the Hire-Purchase Act, the lender must then go to court to take it back, though it may be stored safely if three instalments are unpaid" : ". This shows your progress. The Hire-Purchase Act probably does not cover these goods, because outside motor vehicles it stops at a price of 2,000 naira"}. When the last instalment is paid, a digital title record (a Spore on CKB testnet) and your deposit move to your wallet. The Spore is evidence of completion, not a registered vehicle title.</p>
        <p className="muted">Terms summary generated from the agreement data. Not legal advice.</p>
        {token && <a className="btn secondary" href={`/a/${id}/help`}>Explain in my language, or read it aloud</a>}
      </div>

      <div className="card">
        <div className="bar"><i style={{ width: `${pct}%` }} /><b style={{ left: `${thr}%` }} /></div>
        <p className="muted">{money(st.total_paid, a.currency)} of {money(a.hpPrice, a.currency)} paid · {st.units_credited ?? st.units_paid}/{a.n} days {st.protected && <span className="badge ok">Protected</span>}</p>
      </div>

      {a.acceptance ? (
        <div className="card">
          <p><span className="badge ok">Accepted</span> by <span className="mono">{a.acceptance.address}</span></p>
          {a.onchain.agreementTx && <p className="muted">Agreement on CKB testnet: <a href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer" className="mono">{a.onchain.agreementTx.slice(0, 18)}…</a></p>}
          <a className="btn" href={`/a/${id}/pay`}>Pay instalments</a>
          <a className="btn secondary" href={`/p/${id}`}>Public status and code for the {a.assetType === "solar" ? "kit" : a.assetType}</a>
        </div>
      ) : token ? (
        <div className="card">
          <JoyHint waiting={busy === "Waiting for JoyID…" || busy === "Sign the agreement in JoyID…"} />
          <h2>{addr ? "Accept this agreement" : "Sign in to accept"}</h2>
          {addr ? <>
            <p className="muted">Signed in as <span className="mono">{shortAddress(addr)}</span>. You will sign this text with your passkey:</p>
            <p className="mono">{message}</p>
            <button onClick={acceptWithJoyId} disabled={!!busy || !message}>{busy || "Accept with JoyID (testnet)"}</button>
          </> : <>
            <p>JoyID uses your fingerprint, face or screen lock. No password and no seed phrase. Signing in accepts nothing yet.</p>
            <button disabled={!!busy} onClick={async () => { setErr(""); setBusy("Waiting for JoyID…"); try { await signIn(); } catch (e) { setErr(walletError(e)); } setBusy(""); }}>{busy || "Sign in with JoyID"}</button>
          </>}
        </div>
      ) : (
        <p className="muted">Open the link your lender shared to accept this agreement.</p>
      )}
      {err && <p className="badge bad">{err}</p>}
      <p className="muted"><a href={`/sim/${a.assetType === "solar" ? "solar" : "bike"}/${id}`}>{a.assetType === "solar" ? "Solar device" : "Bike controller"} simulator</a> <span className="badge sim">Simulated</span></p>
    </main>
  );
}
