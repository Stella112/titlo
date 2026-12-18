"use client";
import { useEffect, useState } from "react";
import { api, EXPLORER_TX, money } from "@/lib/api";

interface Shared {
  scope: "summary" | "full"; expires_at: string;
  summary: { agreement_id: string; asset_type: string; currency: string; units_credited: number; units_total: number; total_paid: string; refunded: string; remaining: string; protected: boolean; completed: boolean; returned: boolean; refused_attempts: number; days_behind: number; started: string | null; agreement_tx: string | null };
  receipts?: { j: number; amount: string; paid_at: string; verify_url: string | null }[]; log?: import("@titlo/ckb").SignedReceiptEvent[]; log_head?: string | null; lender_pubkey?: string;
}
export default function SharedPage() {
  const [d, setD] = useState<Shared | null>(null);
  const [err, setErr] = useState("");
  const [log, setLog] = useState<{ ok: boolean; count: number; reason?: string } | null>(null);
  useEffect(() => {
    const t = location.hash.match(/t=([0-9a-f]{48})/)?.[1];
    if (!t) { setErr("This link is incomplete. Ask the buyer to send it again."); return; }
    api<Shared>("POST", "/shared", { body: { token: t } }).then(async (x) => {
      setD(x);
      if (x.log?.length) { const { verifyReceiptLog } = await import("@titlo/ckb"); setLog(await verifyReceiptLog(x.log, x.lender_pubkey!, x.summary.agreement_id, x.log_head ?? undefined)); }
    }).catch((e) => setErr(e.message));
  }, []);
  if (!d) return <main><p className={err ? "badge bad" : "muted"} role="status">{err || "Loading…"}</p></main>;
  const s = d.summary, m = (v: string) => money(v, s.currency);
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Repayment history</h1>
      <p className="muted">Shared by the buyer. This link works until {new Date(d.expires_at).toLocaleString()}, or until the buyer withdraws it.</p>
      <div className="card">
        <div className="row"><span>Product</span><span>{s.asset_type}</span></div>
        <div className="row"><span>Started</span><span>{s.started ? new Date(s.started).toLocaleDateString() : "not yet"}</span></div>
        <div className="row"><span>Days paid</span><span>{s.units_credited} of {s.units_total}</span></div>
        <div className="row"><span>Paid, with deposit</span><span>{m(s.total_paid)}</span></div>
        <div className="row"><span>Refunded</span><span>{m(s.refunded)}</span></div>
        <div className="row"><span>Left to pay</span><span>{m(s.remaining)}</span></div>
        <div className="row"><span>Days behind</span><span>{s.days_behind}</span></div>
        <div className="row"><span>Refused attempts (buyer&apos;s claim)</span><span>{s.refused_attempts}</span></div>
        <div className="row"><span>Status</span><span>{s.completed ? "Fully paid" : s.returned ? "Returned" : s.protected ? "Protected" : "In progress"}</span></div>
      </div>
      {d.scope === "summary" && <p className="muted">These totals come from Titlo. The buyer can also share receipts, which you can check yourself.</p>}
      {log && <p className={`badge ${log.ok ? "ok" : "bad"}`} role="status">{log.ok ? `Checked in this browser: ${log.count} entries signed by the lender, none missing or changed` : `Record problem: ${log.reason}`}</p>}
      {d.receipts && <><h2>Receipts</h2><div className="card">{d.receipts.length ? d.receipts.map((r) => <div className="row" key={r.j}><span>{new Date(r.paid_at).toLocaleDateString()}, day {r.j}</span><span>{m(r.amount)}{r.verify_url && <> · <a href={r.verify_url}>Check</a></>}</span></div>) : <p className="muted">No payments yet.</p>}</div></>}
      {s.agreement_tx && <p className="muted"><a href={EXPLORER_TX + s.agreement_tx} target="_blank" rel="noreferrer">Agreement on CKB</a></p>}
    </main>
  );
}
