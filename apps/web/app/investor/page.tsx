"use client";
import { useState } from "react";
import { money } from "@/lib/api";

interface Row { agreement_id: string; currency: string; asset_type: string; total_paid: string; refunded: string; agreement_tx: string | null; latest_receipt: { j: number; link: string } | null }
type R = { row: Row; ok: boolean | null; note: string; proven: string };
/** The investor opens the lender's export; every row is checked against CKB in this browser, not by Titlo. */
export default function InvestorPage() {
  const [res, setRes] = useState<R[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function open(f?: File) {
    setErr(""); setRes([]); setTotal(0);
    if (!f) return;
    let rows: Row[];
    try { rows = JSON.parse(await f.text()).agreements; if (!Array.isArray(rows)) throw 0; } catch { setErr("Choose the JSON file the lender downloaded from Titlo."); return; }
    if (rows.length > 500) { setErr(`This file has ${rows.length} agreements. This page checks up to 500 at a time.`); return; }
    setTotal(rows.length); setBusy(true);
    const [{ ccc }, { verifyReceipt }] = await Promise.all([import("@ckb-ccc/core"), import("@titlo/ckb")]);
    const client = new ccc.ClientPublicTestnet();
    const one = async (row: Row): Promise<R> => {
      if (!row.agreement_tx) return { row, ok: null, note: "Not accepted yet", proven: "0" };
      if (!row.latest_receipt) return { row, ok: null, note: "No payments yet", proven: "0" };
      try {
        const v = await verifyReceipt(client, { agreementTx: row.agreement_tx, link: row.latest_receipt.link, j: row.latest_receipt.j });
        const claimed = BigInt(row.total_paid) + BigInt(row.refunded);
        const ok = v.receipt_valid && v.agreement_id === row.agreement_id && claimed <= BigInt(v.total_paid_proven);
        return { row, ok, proven: v.receipt_valid ? v.total_paid_proven : "0", note: ok ? `Receipts prove ${v.units_proven} of ${v.n} days` : v.receipt_valid ? "The file claims more than the receipts prove" : v.reason ?? "Not valid" };
      } catch (e) { return { row, ok: false, note: `Could not be checked: ${(e as Error).message}`, proven: "0" }; }
    };
    for (let i = 0; i < rows.length; i += 4) { const part = await Promise.all(rows.slice(i, i + 4).map(one)); setRes((x) => [...x, ...part]); }
    setBusy(false);
  }
  const good = res.filter((r) => r.ok).length, bad = res.filter((r) => r.ok === false).length;
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Check an investor export</h1>
      <div className="card">
        <label>Export file (JSON)<input type="file" accept="application/json,.json" disabled={busy} onChange={(e) => open(e.target.files?.[0])} /></label>
        <p className="muted">Lenders download it from their dashboard. It is checked here, in your browser, against CKB testnet. The file is not uploaded.</p>
        {err && <p className="badge bad" role="alert">{err}</p>}
      </div>
      {total > 0 && <p role="status"><b>{busy ? `Checking ${res.length} of ${total}…` : `${good} proven, ${bad} failed, ${res.length - good - bad} with nothing to check`}</b></p>}
      {res.map((r) => <div className="card" key={r.row.agreement_id}>
        <span className={`badge ${r.ok ? "ok" : r.ok === false ? "bad" : ""}`}>{r.ok ? "Proven" : r.ok === false ? "Failed" : "Nothing to check"}</span>
        <p><span className="mono">{r.row.agreement_id.slice(0, 14)}…</span> {r.row.asset_type}<br /><span className="muted">{r.note}</span></p>
        <div className="row"><span>Claimed, with deposit</span><span>{money(r.row.total_paid, r.row.currency)}</span></div>
        {r.proven !== "0" && <div className="row"><span>Proven before refunds</span><span>{money(r.proven, r.row.currency)}</span></div>}
      </div>)}
      <p className="muted">Receipts prove payments. Refunds, the deposit and arrears are the lender&apos;s statement.</p>
    </main>
  );
}
