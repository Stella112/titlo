"use client";
import { use, useEffect, useState } from "react";
import { Guide } from "@/components/Guide";
import { BuyerNav } from "@/components/BuyerNav";
import { JoyHint } from "@/components/JoyHint";
import { LenderBadge } from "@/components/LenderBadge";
import { Amount } from "@/components/Ui";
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
      setBusy("Saving your agreement, about 30 seconds…");
      await api("POST", `/agreements/${id}/accept`, { token: token!, body: { address, signature: sig.signature, identity: sig.identity, sign_type: sig.signType } });
      location.assign(`/a/${id}/pay`); return;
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
      {a.acceptance && <BuyerNav id={id} />}
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">{a.currency === "tNGN" ? "Amounts in tNGN (testnet), not redeemable" : "Amounts in testnet CKB"}</span></div>
      <h1>{a.assetDescription}</h1>
      <p className="sub">Hire-purchase agreement</p>

      {!st.completed && !st.returned_at && !(st.units_credited ?? st.units_paid) && <Guide at={a.acceptance ? 2 : 1} />}
      <div className="card">
        <div className="row"><span>You pay each day</span><Amount v={a.unitPrice} currency={a.currency} /></div>
        <div className="row"><span>For</span><span>{a.n} days, plus a deposit of {money(a.deposit, a.currency).split(" ")[0]}</span></div>
        <div className="row"><span>Total</span><Amount v={a.hpPrice} currency={a.currency} /></div>
        <div className="row"><span>Price if you paid cash</span><Amount v={a.cashPrice} currency={a.currency} /></div>
        <div className="row"><span>Extra for paying over time</span><Amount v={extra} currency={a.currency} /></div>
      </div>

      {a.acceptance ? (
        <div className="card">
          <p><span className="badge ok">Accepted</span> by <span className="mono">{a.acceptance.address}</span></p>
          {a.onchain.agreementTx && <p className="muted">Agreement on CKB testnet: <a href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer" className="mono">{a.onchain.agreementTx.slice(0, 18)}…</a></p>}
          <a className="btn" href={`/a/${id}/pay`}>Next: get ready to pay</a>
          <a className="btn secondary" href={`/p/${id}`}>Public status and code for the {a.assetType === "solar" ? "kit" : a.assetType}</a>
        </div>
      ) : token ? (
        <div className="card">
          <JoyHint waiting={busy === "Waiting for JoyID…" || busy === "Sign the agreement in JoyID…"} />
          <h2>{addr ? "Sign the agreement" : "Sign with your fingerprint"}</h2>
          {addr ? <>
            <p className="muted">Signed in as <span className="mono">{shortAddress(addr)}</span>. You will sign a short text with your passkey.</p>
            <details><summary className="muted">See the exact text</summary><p className="mono">{message}</p></details>
            <button onClick={acceptWithJoyId} disabled={!!busy || !message}>{busy || "Sign the agreement"}</button>
          </> : <>
            <p>JoyID uses your fingerprint, face or screen lock. No password and no seed phrase. This opens your wallet; you sign the agreement next.</p>
            <button disabled={!!busy} onClick={async () => { setErr(""); setBusy("Waiting for JoyID…"); try { await signIn(); } catch (e) { setErr(walletError(e)); } setBusy(""); }}>{busy || "Continue with JoyID"}</button>
          </>}
        </div>
      ) : (
        <p className="muted">Open the link your lender shared to accept this agreement.</p>
      )}
      {err && <p className="note bad" role="alert">{err}</p>}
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

      <p className="muted"><a href={`/sim/${a.assetType === "solar" ? "solar" : "bike"}/${id}`}>{a.assetType === "solar" ? "Solar device" : "Bike controller"} simulator</a> <span className="badge sim">Simulated</span></p>
    </main>
  );
}
