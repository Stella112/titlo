"use client";
import { useEffect, useState } from "react";
import { hashOf, InvoiceRows, useInvoice } from "@/components/InvoiceBox";
import { Qr, Scan } from "@/components/Qr";

/** A relative pays the buyer's invoice with their own Fiber wallet. The days land on the buyer's agreement. */
export default function PayForSomeone() {
  const [hash, setHash] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { v, err } = useInvoice(hash);
  useEffect(() => setHash(hashOf(location.search)), []);
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Pay for someone</h1>
      {!hash && <div className="card"><p>Scan the code on the buyer&apos;s phone.</p><Scan onCode={(s) => setHash(hashOf(s))} /></div>}
      {err && <p className="badge bad" role="alert">{err}</p>}
      {v && <div className="card" aria-live="polite">
        <InvoiceRows v={v} />
        {v.state === "Paid" && <p className="badge ok">Paid. The days are on the buyer&apos;s agreement.</p>}
        {(v.state === "Cancelled" || v.state === "Expired") && <p>This invoice no longer works. Ask the buyer for a new one.</p>}
        {v.state === "Open" && <>
          <p>Scan this with a Fiber testnet wallet, or copy it.</p>
          <Qr text={v.invoice} label="Fiber testnet invoice" />
          <button className="secondary" onClick={() => navigator.clipboard.writeText(v.invoice).then(() => setCopied(true))}>{copied ? "Copied" : "Copy invoice"}</button>
          {v.agent_can_pay && <a className="btn secondary" href={`/agent?h=${hash}`}>Pay with cash through an agent (simulated)</a>}
        </>}
      </div>}
      <p className="muted">Paying gives you no rights over the product. The receipt belongs to the buyer&apos;s agreement.</p>
    </main>
  );
}
