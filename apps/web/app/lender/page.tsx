"use client";
import { useEffect, useState } from "react";
import { api, money, EXPLORER_TX } from "@/lib/api";

interface Row {
  agreement_id: string; currency: "CKB" | "tNGN"; asset_type: string; asset: string; created_at: string; accepted: boolean; n: number; unit_price: string; hp_price: string;
  units_credited: number; total_paid: string; remaining: string; refunded: string; recovery_pending: string; protected: boolean; completed: boolean; arrears_units: number; returned_at: string | null;
  demo: boolean; holds_pending: { day: number; deadline?: string }[]; refused_attempts: number; grace_days_used: number; agreement_tx: string | null; title_release_tx: string | null;
}
const KEY = "titlo:lender";
type Filter = "all" | "behind" | "holds" | "returned" | "done";
const FILTERS: [Filter, string, (r: Row) => boolean][] = [
  ["all", "All", () => true], ["behind", "Behind", (r) => r.accepted && r.arrears_units > 0 && !r.returned_at && !r.completed], ["holds", "Held payments", (r) => r.holds_pending.length > 0],
  ["returned", "Returned", (r) => !!r.returned_at], ["done", "Completed", (r) => r.completed],
];

export default function LenderPage() {
  const [key, setKey] = useState("");
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [link, setLink] = useState("");

  const load = async (k = key) => {
    try { const r = await api<{ agreements: Row[] }>("GET", "/portfolio/export", { token: k }); setRows(r.agreements.sort((x, y) => y.created_at.localeCompare(x.created_at))); setErr(""); return true; }
    catch (e) { setErr((e as { code?: string }).code === "not_authorised" ? "That key was not accepted." : (e as Error).message); return false; }
  };
  useEffect(() => { const k = sessionStorage.getItem(KEY); if (k) { setKey(k); load(k); } }, []);
  useEffect(() => { if (!key) return; const t = setInterval(() => load(), 15_000); return () => clearInterval(t); }, [key]);
  async function signIn() { if (await load(input.trim())) { sessionStorage.setItem(KEY, input.trim()); setKey(input.trim()); setInput(""); } }
  function signOut() { sessionStorage.removeItem(KEY); setKey(""); setRows(null); setLink(""); }
  async function act(label: string, ask: string, fn: () => Promise<unknown>, done: string) {
    if (!confirm(ask)) return;
    setBusy(label); setErr(""); setNote("");
    try { await fn(); setNote(done); } catch (e) { setErr((e as Error).message); }
    await load(); setBusy("");
  }
  async function create(f: FormData) {
    setBusy("create"); setErr(""); setNote(""); setLink("");
    try {
      const n = Number(f.get("n")), unit = Math.round(Number(f.get("unit")) * 100), dep = Math.round(Number(f.get("deposit")) * 100), cash = Math.round(Number(f.get("cash")) * 100);
      const a = await api<{ id: string; buyer_token: string }>("POST", "/agreements", { token: key, body: {
        asset_type: f.get("asset"), asset_description: f.get("name"), n, unit_price: String(unit), deposit: String(dep), cash_price: String(cash), hp_price: String(dep + n * unit), currency: "tNGN", cooling_off_days: Number(f.get("cooling")) } });
      setLink(`${location.origin}/a/${a.id}#k=${a.buyer_token}`);
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  if (!key || !rows) return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Lender</h1>
      <form className="card" onSubmit={(e) => { e.preventDefault(); signIn(); }}>
        <label htmlFor="key">Lender key</label>
        <input id="key" type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
        <button disabled={input.trim().length < 16}>Open dashboard</button>
        <p className="muted">The key stays in this browser tab and is forgotten when you close it.</p>
        {err && <p className="badge bad" role="alert">{err}</p>}
      </form>
    </main>
  );
  const live = rows.filter((r) => r.accepted);
  const sum = (c: "CKB" | "tNGN", f: (r: Row) => string) => live.filter((r) => r.currency === c).reduce((s, r) => s + BigInt(f(r)), 0n);
  const shown = rows.filter(FILTERS.find((x) => x[0] === filter)![2]);
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">tNGN (testnet), not redeemable</span></div>
      <h1>Lender</h1>
      <div className="card">
        <div className="row"><span>Accepted agreements</span><b>{live.length}</b></div>
        <div className="row"><span>Collected</span><span>{money(sum("tNGN", (r) => r.total_paid), "tNGN")}<br />{money(sum("CKB", (r) => r.total_paid))}</span></div>
        <div className="row"><span>Still to collect</span><span>{money(sum("tNGN", (r) => (r.returned_at ? "0" : r.remaining)), "tNGN")}<br />{money(sum("CKB", (r) => (r.returned_at ? "0" : r.remaining)))}</span></div>
        <div className="row"><span>Behind on payments</span><b>{rows.filter(FILTERS[1]![2]).length}</b></div>
        <div className="row"><span>Held payments to decide</span><b>{rows.reduce((s, r) => s + r.holds_pending.length, 0)}</b></div>
      </div>
      {err && <p className="badge bad" role="alert">{err}</p>}{note && <p className="badge ok" role="status">{note}</p>}

      <details className="card"><summary><b>New agreement</b></summary>
        <form onSubmit={(e) => { e.preventDefault(); create(new FormData(e.currentTarget)); }}>
          <label>Product<select name="asset" defaultValue="bike"><option value="bike">Motorbike</option><option value="car">Car</option><option value="solar">Solar kit</option><option value="phone">Phone</option></select></label>
          <label>Description<input name="name" required maxLength={200} placeholder="125cc motorbike" /></label>
          <label>Cash price (tNGN)<input name="cash" type="number" min="1" step="0.01" required /></label>
          <label>Deposit (tNGN)<input name="deposit" type="number" min="0" step="0.01" required /></label>
          <label>Daily payment (tNGN)<input name="unit" type="number" min="0.01" step="0.01" required /></label>
          <label>Number of days<input name="n" type="number" min="1" max="2000" required /></label>
          <label>Cooling-off days<input name="cooling" type="number" min="0" max="7" defaultValue={7} required /></label>
          <button disabled={!!busy}>{busy === "create" ? "Creating…" : "Create agreement"}</button>
        </form>
        {link && <><p><b>Send this link to the buyer only.</b> It contains their key and is shown once.</p><p className="mono">{link}</p><button className="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => setNote("Link copied"))}>Copy link</button></>}
      </details>

      <div className="badges" role="group" aria-label="Filter agreements">{FILTERS.map(([k, label, f]) => <button key={k} className={`chip ${filter === k ? "on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} ({rows.filter(f).length})</button>)}</div>
      {shown.length === 0 && <p className="muted">No agreements here.</p>}
      {shown.map((r) => (
        <div className="card" key={r.agreement_id}>
          <div className="badges">
            {!r.accepted ? <span className="badge">Not accepted yet</span> : r.returned_at ? <span className="badge">Returned</span> : r.completed ? <span className="badge ok">Completed</span> : r.arrears_units > 0 ? <span className="badge bad">{r.arrears_units} day(s) behind</span> : <span className="badge ok">Up to date</span>}
            {r.protected && <span className="badge ok">Protected</span>}{r.demo && <span className="badge">Demo</span>}
            {r.refused_attempts > 0 && <span className="badge testnet">{r.refused_attempts} refused-payment claim(s)</span>}
            {BigInt(r.recovery_pending) > 0n && <span className="badge testnet">Refund on its way: {money(r.recovery_pending, r.currency)}</span>}
          </div>
          <p><b>{r.asset}</b><br /><span className="mono">{r.agreement_id.slice(0, 12)}…</span></p>
          <div className="row"><span>Days paid</span><span>{r.units_credited} of {r.n}</span></div>
          <div className="row"><span>Paid, with deposit</span><span>{money(r.total_paid, r.currency)}</span></div>
          <div className="row"><span>Left to pay</span><span>{money(r.remaining, r.currency)}</span></div>
          {r.grace_days_used > 0 && <div className="row"><span>Grace days used</span><span>{r.grace_days_used} of 3</span></div>}
          {r.holds_pending.map((h) => (
            <div key={h.day}>
              <p>Payment for day {h.day} is held{h.deadline ? ` until ${new Date(h.deadline).toLocaleString()}` : ""}.</p>
              <div className="grid2">
                <button disabled={!!busy} onClick={() => act("s", `Collect the held payment for day ${h.day}?`, () => api("POST", `/agreements/${r.agreement_id}/holds/${h.day}/settle`, { token: key }), "Payment collected")}>Collect</button>
                <button className="secondary" disabled={!!busy} onClick={() => act("c", `Give back the held payment for day ${h.day}? Later held days go back too.`, () => api("POST", `/agreements/${r.agreement_id}/holds/${h.day}/cancel`, { token: key }), "Payment released to the buyer")}>Give back</button>
              </div>
            </div>
          ))}
          {r.accepted && <button className="secondary" disabled={!!busy} onClick={() => {
            const v = prompt(`Rebate amount in ${r.currency}`); const x = Number(v);
            if (!v || !(x > 0)) return;
            const units = BigInt(Math.round(x * 100)) * (r.currency === "tNGN" ? 1n : 1_000_000n);
            act("r", `Send ${money(units, r.currency)} to the buyer? This cannot be undone.`, () => api("POST", `/agreements/${r.agreement_id}/rebates`, { token: key, body: { amount: units.toString(), reason: "goodwill" } }), "Rebate sent");
          }}>Send a rebate</button>}
          {r.agreement_tx && <p className="muted"><a href={EXPLORER_TX + r.agreement_tx} target="_blank" rel="noreferrer">Agreement on CKB</a>{r.title_release_tx && <> · <a href={EXPLORER_TX + r.title_release_tx} target="_blank" rel="noreferrer">Title released</a></>}</p>}
        </div>
      ))}
      <button className="secondary" onClick={signOut}>Sign out</button>
    </main>
  );
}
