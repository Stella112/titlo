"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface Hook { id: string; url: string; events: string[]; createdAt: string }
interface Delivery { id: string; type: string; attempts: number; status: number | string; at: string }
interface Act { at: string; key: string; action: string; agreement_id: string; amount: string; ok: boolean; error?: string }
interface Usage { key: string; rebate_sent_today: string; rebate_per_day: string; hold_actions_today: number; hold_actions_per_day: number }
const NAMES: Record<string, string> = { "hold.settle": "Collected a held payment", "hold.cancel": "Gave back a held payment", "rebate.send": "Sent a rebate" };
const when = (t: string) => new Date(t).toLocaleString();

/** The lender key's own limits, webhooks and action log, straight from the API. */
export function LenderDev({ token }: { token: string }) {
  const [u, setU] = useState<Usage | null>(null); const [w, setW] = useState<{ webhooks: Hook[]; deliveries: Delivery[] } | null>(null); const [log, setLog] = useState<{ audit: Act[]; entries: number; head: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [secret, setSecret] = useState("");
  const load = () => Promise.all([api<Usage>("GET", "/lender/usage", { token }).then(setU), api<{ webhooks: Hook[]; deliveries: Delivery[] }>("GET", "/webhooks", { token }).then(setW), api<{ audit: Act[]; entries: number; head: string }>("GET", "/lender/audit", { token }).then(setLog)]).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [token]);
  async function run(fn: () => Promise<unknown>) { setBusy(true); setErr(""); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } setBusy(false); }
  const wait = <p className="muted">{err ? "Could not be loaded." : "Loading…"}</p>;
  return (
    <>
      {err && <p className="note bad" role="alert">{err}</p>}
      <section className="card"><h2>This key</h2>
        {!u ? wait : <><div className="row"><span>Name</span><span>{u.key}</span></div><div className="row"><span>Held payments decided today</span><span>{u.hold_actions_today} of {u.hold_actions_per_day}</span></div>
          <div className="row"><span>Rebates sent today, all currencies in base units</span><span>{Number(u.rebate_sent_today).toLocaleString()} of {Number(u.rebate_per_day).toLocaleString()}</span></div></>}
        <p className="muted">Keys and limits are set on the server. This page cannot raise them.</p></section>
      <section className="card"><h2>Webhooks</h2>
        {!w ? wait : w.webhooks.length === 0 ? <p className="muted">No webhooks yet.</p> : <ul className="list">{w.webhooks.map((h) => <li key={h.id}><div><p className="mono">{h.url}</p><small>{h.events.length} event type(s) · added {when(h.createdAt)}</small></div><button className="chip" style={{ width: "auto", padding: "8px 12px", border: "1px solid var(--line)" }} disabled={busy} onClick={() => confirm(`Remove the webhook to ${h.url}?`) && run(() => api("DELETE", `/webhooks/${h.id}`, { token }))}>Remove</button></li>)}</ul>}
        <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, url = String(new FormData(f).get("url")); run(async () => { const r = await api<{ secret: string }>("POST", "/webhooks", { token, body: { url } }); setSecret(r.secret); f.reset(); }); }}>
          <label>Address to notify<input name="url" type="url" pattern="https://.*" placeholder="https://example.com/titlo" required /></label><button className="secondary" disabled={busy}>Add webhook for all events</button>
        </form>
        {secret && <p className="note ok" role="status">Signing secret, shown once: <span className="mono">{secret}</span></p>}
      </section>
      <section className="card"><h2>Recent deliveries</h2>{!w ? wait : !w.deliveries.length ? <p className="muted">No deliveries since the server last started.</p> : <ul className="list">{w.deliveries.slice(0, 10).map((d) => <li key={d.id + d.at}><div><p>{d.type}</p><small>{when(d.at)} · {d.attempts} attempt(s)</small></div><span className={`badge ${Number(d.status) >= 200 && Number(d.status) < 300 ? "ok" : "bad"}`}>{d.status}</span></li>)}</ul>}</section>
      <section className="card"><h2>Money actions log</h2>{!log ? wait : !log.audit.length ? <p className="muted">No money actions yet.</p> : <ul className="list">{log.audit.slice(0, 15).map((x, i) => <li key={i}><div><p>{NAMES[x.action] ?? x.action}</p><small>{when(x.at)} · {x.agreement_id.slice(0, 10)}…{x.error ? ` · ${x.error}` : ""}</small></div><span className={`badge ${x.ok ? "ok" : "bad"}`}>{x.ok ? "Done" : "Refused"}</span></li>)}</ul>}
        {log && <p className="muted">{log.entries} entries, chained by hash: <span className="mono">{log.head.slice(0, 18)}…</span></p>}</section>
      <a className="btn secondary" href="/docs">API, SDK and assistant guide</a>
    </>
  );
}
