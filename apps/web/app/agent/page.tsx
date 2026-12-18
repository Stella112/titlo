"use client";
import { useEffect, useState } from "react";
import { hashOf, InvoiceRows, useInvoice } from "@/components/InvoiceBox";
import { Qr, Scan } from "@/components/Qr";
import { api, money } from "@/lib/api";

interface Done { amount: string; units: number; currency: string; paid_at: string; receipt_url: string | null }
export default function AgentPage() {
  const [hash, setHash] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const { v, err: loadErr } = useInvoice(done ? null : hash);
  useEffect(() => setHash(hashOf(location.search)), []);
  async function pay() {
    setErr(""); setBusy(true);
    try { setDone(await api<Done>("POST", "/agent/pay", { body: { payment_hash: hash } })); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <main>
      <div className="badges"><span className="badge sim">Simulated agent and cash</span><span className="badge testnet">Testnet</span></div>
      <h1>Payment agent</h1>
      <p className="muted">The cash is pretend. The payment is a real Fiber testnet payment from Titlo&apos;s own test node, for demo agreements only.</p>
      {!hash && <div className="card">
        <Scan onCode={(s) => setHash(hashOf(s))} label="Scan the customer's code" />
        <label>Or paste the customer&apos;s payment link<input value={text} onChange={(e) => setText(e.target.value)} /></label>
        <button className="secondary" disabled={!hashOf(text)} onClick={() => setHash(hashOf(text))}>Open</button>
      </div>}
      {(err || loadErr) && <p className="badge bad" role="alert">{err || loadErr}</p>}
      {v && !done && <div className="card">
        <InvoiceRows v={v} />
        {v.state === "Open" && (v.agent_can_pay ? <button disabled={busy} onClick={pay}>{busy ? "Paying over Fiber…" : `Cash received: pay ${money(v.amount, v.currency)}`}</button> : <p>The simulated agent pays demo agreements in tNGN only.</p>)}
        {v.state === "Paid" && v.agent_can_pay && <button disabled={busy} onClick={pay}>Show the receipt</button>}
      </div>}
      {done && <div className="card print" role="status">
        <p className="badge ok">Paid</p>
        <div className="row"><span>Amount</span><b>{money(done.amount, done.currency)}</b></div>
        <div className="row"><span>Days</span><span>{done.units}</span></div>
        <div className="row"><span>When</span><span>{new Date(done.paid_at).toLocaleString()}</span></div>
        {done.receipt_url && <><p>The customer scans this to keep the receipt.</p><Qr text={done.receipt_url} label="Receipt link" /><a className="btn secondary" href={done.receipt_url}>Check the receipt</a></>}
        <button className="secondary" onClick={() => print()}>Print</button>
      </div>}
      {hash && <button className="secondary" onClick={() => { setHash(null); setDone(null); setErr(""); setText(""); }}>Next customer</button>}
    </main>
  );
}
