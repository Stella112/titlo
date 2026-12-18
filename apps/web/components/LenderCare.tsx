"use client";
// Lender side of a care plan (C35): start one, then take or give back each held step.
import { useEffect, useState } from "react";
import { api, money } from "@/lib/api";
interface Step { n: number; label: string; amount: string; state: string; decide_by: string | null }
interface Order { id: string; title: string; steps: Step[] }
const WORDS: Record<string, string> = { Unpaid: "not paid", Open: "not paid", Received: "held", Paid: "taken", Cancelled: "given back", Expired: "given back" };
export function LenderCare({ id, token, unit, currency, onDone }: { id: string; token: string; unit: string; currency?: string; onDone: () => void }) {
  const [o, setO] = useState<Order[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const load = () => api<{ orders: Order[] }>("GET", `/agreements/${id}/care`, { token }).then((r) => setO(r.orders)).catch(() => undefined);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [id]);
  async function go(ask: string, path: string, body: unknown) {
    if (!confirm(ask)) return;
    setBusy(true); setErr("");
    try { await api("POST", `/agreements/${id}/care${path}`, { token, body }); onDone(); } catch (e) { setErr((e as Error).message); }
    await load(); setBusy(false);
  }
  const half = (BigInt(unit) / 2n || 1n).toString();
  return (
    <>
      {o.map((x) => <div key={x.id}><p><b>{x.title}</b></p>{x.steps.map((s) => (
        <div key={s.n}><div className="row"><span>{s.n}. {s.label}</span><span>{money(s.amount, currency)} · {WORDS[s.state] ?? s.state}</span></div>
          {s.state === "Received" && <div className="grid2">
            <button disabled={busy} onClick={() => go(`Was "${s.label}" done? This takes the held ${money(s.amount, currency)}.`, `/${x.id}/steps/${s.n}/settle`, {})}>Done, collect</button>
            <button className="secondary" disabled={busy} onClick={() => go(`Give back the held ${money(s.amount, currency)}?`, `/${x.id}/steps/${s.n}/cancel`, {})}>Give back</button></div>}
        </div>))}</div>)}
      <button className="secondary" disabled={busy} onClick={() => go("Offer the buyer a three-step service? They pay each step only as it comes.", "", { title: "Service and repair", step_hours: 6, steps: [{ label: "Inspection", amount: half }, { label: "Parts and repair", amount: unit }, { label: "Final test", amount: half }] })}>Offer a service plan</button>
      {err && <p className="badge bad" role="alert">{err}</p>}
    </>
  );
}
