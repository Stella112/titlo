"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { SAMPLE } from "./sample";

interface Quote { amount: number; quote: string }
interface Audit {
  disclaimer: string; currency: string; method: string; model: string; took_ms: number; unverified: string[]; protected_threshold: string | null;
  figures: { cash_price: Quote | null; stated_total: Quote | null };
  computed: { steps: { label: string; amount: number }[]; total: number; cost_above_cash_price: number | null; times_cash_price: number | null } | null;
  findings: { level: "problem" | "check" | "info"; title: string; detail: string; quote?: string }[];
  corrections: { current: string; proposed: string; why: string }[];
}

export default function CheckPage() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [r, setR] = useState<Audit | null>(null);
  const amt = (n: number) => `${r?.currency ?? ""} ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`.trim();

  async function file(f?: File) {
    if (!f) return;
    setErr("");
    if (f.size > 100_000 || !/\.(txt|md)$/i.test(f.name)) { setErr("Choose a .txt file, or copy and paste the contract text."); return; }
    setText(await f.text());
  }
  async function run() {
    setErr(""); setR(null); setBusy(true);
    try { setR(await api<Audit>("POST", "/contracts/check", { body: { text } })); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <main>
      <div className="badges"><span className="badge">AI guidance, not legal advice</span></div>
      <h1>Check a contract</h1>
      <p>Paste an instalment contract before you sign it. See what you would really pay, and which terms to question.</p>
      <div className="card">
        <label htmlFor="contract">Contract text</label>
        <textarea id="contract" rows={9} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole contract here" />
        <label className="btn secondary">Upload a text file<input type="file" accept=".txt,.md,text/plain" hidden onChange={(e) => file(e.target.files?.[0])} /></label>
        <button className="secondary" onClick={() => setText(SAMPLE)}>Use a sample contract</button>
        <button onClick={run} disabled={busy || text.trim().length < 80}>{busy ? "Reading the contract… (about 10 seconds)" : "Check this contract"}</button>
        <p className="muted">The text goes to an AI service (Fortytwo) to be read. Titlo does not store it. Remove names and phone numbers first.</p>
        {err && <p className="badge bad" role="alert">{err}</p>}
      </div>
      {r && (
        <div aria-live="polite">
          {r.computed && (
            <div className="card">
              <h2 style={{ marginTop: 0 }}>What you would really pay</h2>
              {r.computed.steps.map((s) => <div className="row" key={s.label}><span>{s.label}</span><span>{amt(s.amount)}</span></div>)}
              <div className="row"><span>Total</span><b>{amt(r.computed.total)}</b></div>
              {r.figures.stated_total && <div className="row"><span>Total the contract states</span><span>{amt(r.figures.stated_total.amount)}</span></div>}
              {r.figures.cash_price && <div className="row"><span>Cash price</span><span>{amt(r.figures.cash_price.amount)}</span></div>}
              {r.computed.cost_above_cash_price !== null && <div className="row"><span>Cost of paying in instalments</span><b>{amt(r.computed.cost_above_cash_price)}</b></div>}
            </div>
          )}
          <h2>What to look at</h2>
          {r.findings.map((f, i) => (
            <div className="card" key={i}>
              <span className={`badge ${f.level === "problem" ? "bad" : f.level === "check" ? "testnet" : "ok"}`}>{f.level === "problem" ? "Problem" : f.level === "check" ? "Ask about this" : "Looks right"}</span>
              <p><b>{f.title}</b><br />{f.detail}</p>
              {f.quote && <blockquote className="muted">“{f.quote}”</blockquote>}
            </div>
          ))}
          {r.corrections.length > 0 && <h2>Ask the lender to change this</h2>}
          {r.corrections.map((c, i) => (
            <div className="card" key={i}>
              <p className="muted">Now: “{c.current}”</p>
              <p><b>Proposed:</b> {c.proposed}</p>
              <p className="muted">{c.why}</p>
            </div>
          ))}
          {r.unverified.length > 0 && <p className="muted">Left out because we could not find it word for word in your text: {r.unverified.join(", ")}.</p>}
          <p className="muted">{r.method} {r.disclaimer}. The law must be confirmed by a lawyer.</p>
        </div>
      )}
    </main>
  );
}
