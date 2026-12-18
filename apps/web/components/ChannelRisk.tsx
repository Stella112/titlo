"use client";
import { useEffect, useState } from "react";
import { api, money } from "@/lib/api";

interface Risk {
  channels: { channel_id: string; currency: string; can_receive: string; can_send: string; held_payments: number; held_ceiling: number; held_value: string; soonest_expiry: string | null; warnings: string[] }[];
  undecided_holds: { agreement_id: string; day: number; amount: string; currency: string; decide_by: string | null }[];
  policy: { hold_decision_hours_max: number; payment_expiry_hours: number; force_close_margin_minutes: number };
}
/** Lender: payment-channel room and held payments that are running out of time (C26, C32). */
export function ChannelRisk({ token }: { token: string }) {
  const [r, setR] = useState<Risk | null>(null);
  useEffect(() => {
    const load = () => api<Risk>("GET", "/lender/channel-risk", { token }).then(setR).catch(() => undefined);
    load(); const i = setInterval(load, 30_000); return () => clearInterval(i);
  }, [token]);
  if (!r) return null;
  const n = r.channels.reduce((s, c) => s + c.warnings.length, 0);
  return (
    <details className="card" open><summary><b>Payment channels</b> {n ? <span className="badge bad">{n} warning(s)</span> : <span className="badge ok">No warnings</span>}</summary>
      {r.channels.map((c) => (
        <div key={c.channel_id}>
          <div className="row"><span>{c.currency === "tNGN" ? "tNGN (testnet)" : "CKB (testnet)"} channel</span><span className="mono">{c.channel_id.slice(0, 10)}…</span></div>
          <div className="row"><span>Can still receive</span><span>{money(c.can_receive, c.currency)}</span></div>
          <div className="row"><span>Can send back (refunds, rebates)</span><span>{money(c.can_send, c.currency)}</span></div>
          <div className="row"><span>Held now</span><span>{c.held_payments} payment(s), {money(c.held_value, c.currency)}</span></div>
          {c.soonest_expiry && <div className="row"><span>First one expires</span><span>{new Date(c.soonest_expiry).toLocaleString()}</span></div>}
          {c.warnings.map((w) => <p key={w} className="badge bad">{w[0]!.toUpperCase() + w.slice(1)}</p>)}
        </div>))}
      {r.undecided_holds.map((h) => <p key={h.agreement_id + h.day}>Decide day {h.day} of {h.agreement_id.slice(0, 10)}…{h.decide_by ? ` by ${new Date(h.decide_by).toLocaleString()}` : ""}: {money(h.amount, h.currency)}.</p>)}
      <p className="muted">Holds are decided within {r.policy.hold_decision_hours_max} hours; the payment itself lasts {r.policy.payment_expiry_hours} hours. Fiber closes a channel by force when a held payment gets within {r.policy.force_close_margin_minutes} minutes of expiring.</p>
    </details>
  );
}
