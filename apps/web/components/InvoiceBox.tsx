"use client";
import { useEffect, useState } from "react";
import { api, money } from "@/lib/api";

export interface InvoiceView { payment_hash: string; invoice: string; state: string; units: number; amount: string; currency: string; asset_type: string; expires_at: string; agent_can_pay: boolean }
/** Accepts a /pay link, or the 0x payment hash itself. */
export const hashOf = (s: string) => s.match(/0x[0-9a-f]{64}/i)?.[0].toLowerCase() ?? null;

export function useInvoice(hash: string | null) {
  const [v, setV] = useState<InvoiceView | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setV(null); setErr("");
    if (!hash) return;
    let stop = false, t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const x = await api<InvoiceView>("GET", `/invoices/${hash}`);
        if (stop) return;
        setV(x); setErr("");
        if (["Paid", "Cancelled", "Expired"].includes(x.state)) return;
      } catch (e) {
        if (stop) return;
        setErr((e as Error).message);
        if ((e as { code?: string }).code === "not_found") return;
      }
      t = setTimeout(load, 3000);
    };
    load();
    return () => { stop = true; clearTimeout(t); };
  }, [hash]);
  return { v, err };
}
export function InvoiceRows({ v }: { v: InvoiceView }) {
  return <>
    <div className="row"><span>For</span><span>{v.units} day(s), {v.asset_type === "bike" ? "motorbike" : v.asset_type === "solar" ? "solar kit" : v.asset_type}</span></div>
    <div className="row"><span>Amount</span><b>{money(v.amount, v.currency)}</b></div>
    <div className="row"><span>Status</span><span>{v.state === "Open" ? "Waiting for payment" : v.state === "Received" ? "Held" : v.state}</span></div>
  </>;
}
