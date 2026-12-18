"use client";
import { LenderCare } from "@/components/LenderCare";
import { ChannelRisk } from "@/components/ChannelRisk";
import { useEffect, useState, type ReactNode } from "react";
import { ChartPie, CodeXml, FileSearch, FileText, HandCoins, Inbox, LayoutDashboard, Plus, Scale, Waypoints } from "lucide-react";
import { LenderDev } from "@/components/LenderDev";
import { Amount, AssetIcon, percent, SECTOR } from "@/components/Ui";
import { Assist, LangPicker, useLang } from "@/components/Speak";
import { api, API, lenderTokenKey, money, EXPLORER_TX } from "@/lib/api";

interface Row {
  agreement_id: string; currency: "CKB" | "tNGN"; asset_type: string; asset: string; created_at: string; accepted: boolean; n: number; unit_price: string; hp_price: string;
  units_credited: number; total_paid: string; remaining: string; refunded: string; recovery_pending: string; protected: boolean; completed: boolean; arrears_units: number; returned_at: string | null;
  demo: boolean; holds_pending: { day: number; deadline?: string }[]; refused_attempts: number; grace_days_used: number; agreement_tx: string | null; title_release_tx: string | null;
  grace_requests: { id: string; days: number; reason: string; at: string }[]; disputes: number;
}
const KEY = "titlo:lender";
type Filter = "all" | "behind" | "grace" | "holds" | "protected" | "disputes" | "returned" | "done";
type View = "overview" | "requests" | "collections" | "agreements" | "disputes" | "portfolio" | "channels" | "new" | "dev";
const VIEWS: [View, string, typeof Inbox][] = [["overview", "Overview", LayoutDashboard], ["requests", "Requests", Inbox], ["collections", "Collections", HandCoins], ["agreements", "Agreements", FileText], ["disputes", "Disputes", Scale], ["portfolio", "Portfolio", ChartPie], ["channels", "Payment channels", Waypoints], ["new", "New agreement", Plus], ["dev", "Developers", CodeXml]];
const OWNER_ONLY: View[] = ["channels", "new", "dev"]; // a demo visitor's key covers one agreement only
const FILTERS: [Filter, string, (r: Row) => boolean][] = [
  ["all", "All", () => true], ["behind", "Behind", (r) => r.accepted && r.arrears_units > 0 && !r.returned_at && !r.completed], ["grace", "Grace requests", (r) => r.grace_requests.length > 0], ["holds", "Held payments", (r) => r.holds_pending.length > 0],
  ["protected", "Protected", (r) => r.protected && !r.completed], ["disputes", "Disputes", (r) => r.disputes > 0 || r.refused_attempts > 0],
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
  const [demo, setDemo] = useState(false);
  const [lang, setLang] = useLang();
  const [view, setView] = useState<View>("overview");
  useEffect(() => { const f = () => { const h = location.hash.slice(1) as View; setView(VIEWS.some((v) => v[0] === h) ? h : "overview"); }; f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);

  const load = async (k = key) => {
    try { const r = await api<{ agreements: Row[] }>("GET", "/portfolio/export", { token: k }); setRows(r.agreements.sort((x, y) => y.created_at.localeCompare(x.created_at))); setErr(""); return true; }
    catch (e) { setErr((e as { code?: string }).code === "not_authorised" ? "That key was not accepted." : (e as Error).message); return false; }
  };
  useEffect(() => {
    const d = new URLSearchParams(location.search).get("demo"), own = d ? localStorage.getItem(lenderTokenKey(d)) : null;
    if (d && !own) setErr("This browser has no lender key for that demo. Start a new demo.");
    const k = own ?? (d ? null : sessionStorage.getItem(KEY));
    setDemo(!!own);
    if (k) { setKey(k); load(k); }
  }, []);
  async function download(csv: boolean) {
    setErr("");
    const r = await fetch(`${API}/portfolio/export${csv ? "?format=csv" : ""}`, { headers: { authorization: `Bearer ${key}` } }).catch(() => null);
    if (!r?.ok) { setErr("The export could not be downloaded. Try again."); return; }
    const url = URL.createObjectURL(await r.blob()), l = document.createElement("a");
    l.href = url; l.download = `titlo-export-${new Date().toISOString().slice(0, 10)}.${csv ? "csv" : "json"}`; l.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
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
      <h1>Lender workspace</h1>
      <p className="sub">Collections, requests and records for your financed assets.</p>
      <form className="card" onSubmit={(e) => { e.preventDefault(); signIn(); }}>
        <label htmlFor="key">Lender key</label>
        <input id="key" type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
        <button disabled={input.trim().length < 16}>Open dashboard</button>
        <p className="muted">The key stays in this browser tab and is forgotten when you close it. No key? <a href="/#demo">Start a demo</a>, then open it as the lender.</p>
        {err && <p className="badge bad" role="alert">{err}</p>}
      </form>
    </main>
  );
  const live = rows.filter((r) => r.accepted);
  const sum = (c: "CKB" | "tNGN", f: (r: Row) => string, of = live) => of.filter((r) => r.currency === c).reduce((s, r) => s + BigInt(f(r)), 0n);
  const left = (r: Row) => (r.returned_at ? "0" : r.remaining);
  const is = (k: Filter) => rows.filter(FILTERS.find((x) => x[0] === k)![2]);
  const holds = rows.reduce((s, r) => s + r.holds_pending.length, 0), graces = rows.reduce((s, r) => s + r.grace_requests.length, 0);
  // Days credited against days that have fallen due, on agreements still running.
  const running = live.filter((r) => !r.returned_at && !r.completed), got = running.reduce((s, r) => s + r.units_credited, 0), late = running.reduce((s, r) => s + r.arrears_units, 0);
  const go = (v: View, f?: Filter) => { if (f) setFilter(f); if (location.hash.slice(1) !== v) location.hash = v; scrollTo(0, 0); };
  const count: Partial<Record<View, number>> = { requests: holds + graces, collections: is("behind").length, disputes: rows.reduce((s, r) => s + r.disputes, 0) };
  const both = (f: (r: Row) => string, of = live) => { const n = sum("tNGN", f, of), k = sum("CKB", f, of); return <><Amount v={n} currency="tNGN" />{k > 0n && <small className="faint" style={{ display: "block" }}>and {money(k)}</small>}</>; };
  const doing: [string, number, View, Filter][] = [["Held payments to decide", holds, "requests", "holds"], ["Grace requests to answer", graces, "requests", "grace"], ["Agreements behind on payments", is("behind").length, "collections", "behind"], ["Open disputes", count.disputes!, "disputes", "disputes"], ["Returned assets", is("returned").length, "agreements", "returned"]];
  const todo = doing.filter((x) => x[1] > 0);
  const sectors = [...new Set(live.map((r) => r.asset_type))];
  const agreement = (r: Row) => (
        <article className="card" key={r.agreement_id}>
          <div className="badges">
            {!r.accepted ? <span className="badge">Not accepted yet</span> : r.returned_at ? <span className="badge">Returned</span> : r.completed ? <span className="badge ok">Completed</span> : r.arrears_units > 0 ? <span className="badge bad">{r.arrears_units} day(s) behind</span> : <span className="badge ok">Up to date</span>}
            {r.protected && <span className="badge ok">Protected</span>}{r.demo && <span className="badge">Demo</span>}
            {r.refused_attempts > 0 && <span className="badge testnet">{r.refused_attempts} refused-payment claim(s)</span>}
            {r.disputes > 0 && <span className="badge bad">{r.disputes} dispute(s)</span>}
            {BigInt(r.recovery_pending) > 0n && <span className="badge testnet">Refund on its way: {money(r.recovery_pending, r.currency)}</span>}
          </div>
          <div className="head-row" style={{ justifyContent: "flex-start", alignItems: "center", gap: 12 }}><AssetIcon type={r.asset_type} /><p style={{ margin: 0 }}><b>{r.asset}</b><br /><span className="mono">{r.agreement_id.slice(0, 12)}…</span></p></div>
          <div className="meter"><p><span>Paid</span><b>{percent(r.total_paid, r.hp_price)}%</b></p><div className="bar"><i style={{ width: `${percent(r.total_paid, r.hp_price)}%` }} /></div></div>
          <div className="row"><span>Days paid</span><span>{r.units_credited} of {r.n}</span></div>
          <div className="row"><span>Paid, with deposit</span><span>{money(r.total_paid, r.currency)}</span></div>
          <div className="row"><span>Left to pay</span><span>{money(r.remaining, r.currency)}</span></div>
          {r.grace_days_used > 0 && <div className="row"><span>Grace days used</span><span>{r.grace_days_used} of 3</span></div>}
          {r.grace_requests.map((g) => (
            <div className="wait-box" key={g.id}>
              <p>Asks for {g.days} grace day(s): {g.reason}</p>
              <div className="grid2">
                <button disabled={!!busy} onClick={() => act("g", `Approve ${g.days} grace day(s)? The asset stays unlocked for that time.`, () => api("POST", `/agreements/${r.agreement_id}/grace/${g.id}/approve`, { token: key }), "Grace approved")}>Approve</button>
                <button className="secondary" disabled={!!busy} onClick={() => act("g", "Decline this grace request?", () => api("POST", `/agreements/${r.agreement_id}/grace/${g.id}/decline`, { token: key }), "Grace declined")}>Decline</button>
              </div>
            </div>
          ))}
          {r.holds_pending.map((h) => (
            <div className="wait-box" key={h.day}>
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
          {r.accepted && !r.returned_at && <LenderCare id={r.agreement_id} token={key} unit={r.unit_price} currency={r.currency} onDone={() => load()} />}
          {r.accepted && <Assist label="Summarise this repayment record (AI)" lang={lang} call={() => api("POST", `/agreements/${r.agreement_id}/risk`, { token: key, body: { language: lang } })} />}
          {r.agreement_tx && <p className="muted"><a href={EXPLORER_TX + r.agreement_tx} target="_blank" rel="noreferrer">Agreement on CKB</a>{r.title_release_tx && <> · <a href={EXPLORER_TX + r.title_release_tx} target="_blank" rel="noreferrer">Title released</a></>}</p>}
        </article>
  );
  const listOf = (l: Row[], empty: string) => l.length ? <div className="two">{l.map(agreement)}</div> : <div className="card"><p className="muted">{empty}</p></div>;
  const sector = <section className="card"><h2>Paid so far, by asset type</h2>{sectors.length === 0 ? <p className="muted">No accepted agreements yet.</p> : sectors.flatMap((t) => (["tNGN", "CKB"] as const).map((c) => {
    const of = live.filter((r) => r.asset_type === t && r.currency === c); if (!of.length) return null;
    const p = percent(sum(c, (r) => r.total_paid, of), sum(c, (r) => r.hp_price, of));
    return <div className="meter" key={t + c} title={`${money(sum(c, (r) => r.total_paid, of), c)} of ${money(sum(c, (r) => r.hp_price, of), c)}`}><p><span>{SECTOR[t] ?? t} ({of.length}){c === "CKB" ? ", in CKB" : ""}</span><b>{p}%</b></p><div className="bar"><i style={{ width: `${p}%` }} /></div></div>;
  }))}<p className="muted">Share of the full price, deposit included.</p></section>;
  const BODY: Record<View, () => ReactNode> = {
    overview: () => <>
      <div className="kpis">
        <div className="card"><p className="muted">Running agreements</p><p className="n">{running.length}</p><p className="faint">{live.length} accepted in all</p></div>
        <div className="card"><p className="muted">Outstanding</p><div className="n">{both(left)}</div></div>
        <div className="card"><p className="muted">Collected</p><div className="n">{both((r) => r.total_paid)}</div></div>
        <div className="card"><p className="muted">Days paid of days due</p><p className="n">{got + late ? `${Math.round((got / (got + late)) * 1000) / 10}%` : "No data"}</p><p className="faint">{late} day(s) late</p></div>
      </div>
      <div className="two">
        <section className="card"><h2>Needs attention</h2>{todo.length === 0 ? <p className="muted">Nothing is waiting for you.</p> : <ul className="list">{todo.map(([n, c, v, f]) => <li key={n}><button onClick={() => go(v, f)}>{n}<b>{c}</b></button></li>)}</ul>}</section>
        {sector}
      </div>
    </>,
    requests: () => listOf(rows.filter((r) => r.holds_pending.length || r.grace_requests.length), "No held payments or grace requests are waiting."),
    collections: () => listOf([...is("behind")].sort((x, y) => y.arrears_units - x.arrears_units), "Nobody is behind on payments."),
    agreements: () => <><div className="seg" role="group" aria-label="Filter agreements">{FILTERS.map(([k, label, f]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} ({rows.filter(f).length})</button>)}</div>{listOf(is(filter), "No agreements here.")}</>,
    disputes: () => <><p className="muted">A refused-payment claim is the buyer&apos;s own statement, not proof of payment.</p>{listOf(is("disputes"), "No disputes or refused-payment claims.")}</>,
    portfolio: () => <div className="two">{sector}<section className="card"><h2>Export with proofs</h2><div className="grid2"><button className="secondary" onClick={() => download(false)}>Export (JSON)</button><button className="secondary" onClick={() => download(true)}>Export (CSV)</button></div><p className="muted">An investor can check the JSON file against CKB at <a href="/investor">this page</a>, without trusting Titlo. It holds the latest receipt of each agreement, so share it with care.</p></section>
      <section className="card"><h2>Ownership records</h2><div className="row"><span>Recorded on CKB</span><b>{live.filter((r) => r.agreement_tx).length} of {live.length}</b></div><div className="row"><span>Protected buyers</span><b>{live.filter((r) => r.protected).length}</b></div><div className="row"><span>Paid in full</span><b>{is("done").length}</b></div><div className="row"><span>Titles released</span><b>{live.filter((r) => r.title_release_tx).length}</b></div></section></div>,
    channels: () => <><ChannelRisk token={key} /><p className="muted">These are the lender&apos;s own Fiber channels. Warnings appear before a held payment runs out of time.</p></>,
    new: () => <section className="card">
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
    </section>,
    dev: () => <LenderDev token={key} />,
  };
  const shownView: View = demo && OWNER_ONLY.includes(view) ? "overview" : view;
  return (
    <main className="wide">
      <div className="work">
        <nav className="side" aria-label="Workspace">
          {VIEWS.filter((v) => !demo || !OWNER_ONLY.includes(v[0])).map(([v, n, I]) => <button key={v} aria-current={shownView === v ? "page" : undefined} onClick={() => go(v, v === "agreements" ? "all" : undefined)}><I size={18} strokeWidth={1.75} aria-hidden="true" />{n}{count[v] ? <b>{count[v]}</b> : null}</button>)}
          <a href="/check"><FileSearch size={18} strokeWidth={1.75} aria-hidden="true" />Contract check</a>
        </nav>
        <div>
          <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">tNGN (testnet), not redeemable</span></div>
          <h1>{VIEWS.find((v) => v[0] === shownView)![1]}</h1>
          {demo && <p className="sub">You are the lender of your own demo agreement. This view can touch nothing else.</p>}
          {err && <p className="note bad" role="alert">{err}</p>}{note && <p className="note ok" role="status">{note}</p>}
          {BODY[shownView]()}
          <div className="head-row" style={{ marginTop: 24 }}><LangPicker value={lang} onChange={setLang} />{demo ? <a className="btn secondary" style={{ width: "auto" }} href="/account">Back to my assets</a> : <button className="secondary" style={{ width: "auto" }} onClick={signOut}>Sign out</button>}</div>
          <p className="muted">The language applies to AI summaries.</p>
        </div>
      </div>
    </main>
  );
}
