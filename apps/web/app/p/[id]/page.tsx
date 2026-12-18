"use client";
import { use, useEffect, useState } from "react";
import { Qr } from "@/components/Qr";
import { api, EXPLORER_TX, money, type Agreement } from "@/lib/api";

type Check = { ok: boolean; text: string } | null;
/** What anyone sees after scanning the code on the asset: totals and status, never names or payment details. */
export default function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [a, setA] = useState<(Agreement & { returnedAt: string | null }) | null>(null);
  const [err, setErr] = useState("");
  const [check, setCheck] = useState<Check>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(`${location.origin}/p/${id}`);
    api("GET", `/agreements/${id}`).then(async (x) => {
      setA(x);
      const { agreementTx: ag, protectedTx: pr } = x.onchain;
      if (!ag) return;
      try {
        const [{ ccc }, ckb] = await Promise.all([import("@ckb-ccc/core"), import("@titlo/ckb")]);
        const client = new ccc.ClientPublicTestnet();
        const rec = pr ? await ckb.readRecord(client, pr) : null;
        const b = rec?.record as unknown as { j?: number; x_j?: string; commitment?: string } | undefined;
        const v = await ckb.verifyReceipt(client, { agreementTx: ag, link: b?.x_j ?? x.x0, j: b?.x_j ? b.j ?? 0 : 0, ...(pr ? { protectedTx: pr } : {}) });
        if (v.agreement_id !== x.id || !v.lender_sig_valid) setCheck({ ok: false, text: "The agreement on CKB does not match this page." });
        else if (!pr) setCheck({ ok: true, text: "Agreement found on CKB, signed by the lender. No Protected record yet." });
        else if (v.protected_record?.private) setCheck(v.protected_record.statement_valid && v.protected_record.sig_valid
          ? { ok: true, text: `Protected record found on CKB, signed by the lender: ${v.protected_record.units_credited} of ${v.n} days credited. The receipt itself stays private.` }
          : { ok: false, text: "The Protected record on CKB did not pass the check." });
        else setCheck(v.protected_record?.link_valid && v.protected_record.sig_valid && v.protected_by_receipt
          ? { ok: true, text: `Protected record checked against CKB: at least ${money(v.total_paid_proven, v.currency)} was paid by day ${v.protected_record.j}.` }
          : { ok: false, text: "The Protected record on CKB did not pass the check." });
      } catch { setCheck({ ok: false, text: "CKB testnet could not be reached, so these figures are Titlo's own, unchecked." }); }
    }).catch((e) => setErr(e.message));
  }, [id]);
  if (!a) return <main><p className={err ? "badge bad" : "muted"}>{err || "Loading…"}</p></main>;
  const st = a.status as typeof a.status & { tendered: string };
  const m = (v: string) => money(v, a.currency);
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>{a.assetDescription}</h1>
      <div className="card">
        {st.completed ? <p className="big"><span className="badge ok">Fully paid</span></p>
          : a.returnedAt ? <p className="big"><span className="badge">Returned to the lender</span></p>
          : st.protected ? <><p className="big"><span className="badge ok">Protected</span></p>{a.assetType === "bike" || a.assetType === "car" ? <p><b>Court order required.</b> The buyer has paid at least {st.threshold} of the price. Under section 9 of the Hire-Purchase Act, the owner must go to court to take this back. After three unpaid instalments the owner may store it safely until the court decides.</p> : <p>The buyer has paid at least {st.threshold} of the price. The Hire-Purchase Act probably does not cover these goods: outside motor vehicles it stops at a price of 2,000 naira.</p>}</>
          : <><p className="big"><span className="badge">Not yet Protected</span></p><p>Protected starts when {st.threshold} of the price is paid.</p></>}
        {check && <p className={`badge ${check.ok ? "ok" : "bad"}`} role="status">{check.text}</p>}
        {!check && a.onchain.agreementTx && <p className="muted">Checking against CKB in this browser…</p>}
      </div>
      <div className="card">
        <div className="row"><span>Price in instalments</span><span>{m(a.hpPrice)}</span></div>
        <div className="row"><span>Paid, with deposit</span><span>{m(st.total_paid)}</span></div>
        <div className="row"><span>Refunded</span><span>{m(st.refunded)}</span></div>
        <div className="row"><span>Refused attempts (buyer&apos;s claim)</span><span>{m(st.tendered)}</span></div>
        <div className="row"><span>Left to pay</span><span>{m(st.remaining)}</span></div>
      </div>
      {a.onchain.agreementTx && <p className="muted"><a href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer">Agreement on CKB</a>{a.onchain.protectedTx && <> · <a href={EXPLORER_TX + a.onchain.protectedTx} target="_blank" rel="noreferrer">Protected record</a></>}</p>}
      <details className="card print"><summary>Code for the {a.assetType === "solar" ? "kit" : a.assetType}</summary>{url && <Qr text={url} label="Code that opens this page" />}<button className="secondary" onClick={() => print()}>Print</button></details>
      <p className="muted">Not legal advice. This page names nobody. Detailed history is shown only if the buyer shares it.</p>
    </main>
  );
}
