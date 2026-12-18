"use client";
import { use, useEffect, useState } from "react";
import { BuyerNav } from "@/components/BuyerNav";
import { Qr } from "@/components/Qr";
import { Assist, LangPicker, Speak, useLang, type Lang } from "@/components/Speak";
import { api, buyerToken, EXPLORER_TX, type Agreement } from "@/lib/api";
import { useJump } from "@/lib/jump";

interface Doc { id: string; title: string; language: Lang; draft: boolean; text: string }
interface Pack { documents: Doc[]; notes: string[]; protected: boolean; disputes: { id: string; at: string; txHash?: string }[] }
interface ShareRow { id: string; scope: "summary" | "full"; at: string; expiresAt: string }

/** Buyer's help page: AI explanations, rights pack, disputes and history sharing. */
export default function HelpPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [a, setA] = useState<Agreement | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lang, setLang] = useLang();
  const [pack, setPack] = useState<Pack | null>(null);
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [fresh, setFresh] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [earn, setEarn] = useState("");
  const [cost, setCost] = useState("");
  const [why, setWhy] = useState("");
  const [days, setDays] = useState("1");
  const [scope, setScope] = useState<"summary" | "full">("summary");
  const [keep, setKeep] = useState("7");

  const loadShares = (t: string) => api<{ shares: ShareRow[] }>("GET", `/agreements/${id}/shares`, { token: t }).then((r) => setShares(r.shares));
  useEffect(() => {
    const t = buyerToken(id);
    setToken(t);
    api<Agreement>("GET", `/agreements/${id}`, { token: t ?? undefined }).then(setA).catch((e) => setErr(e.message));
    if (t) loadShares(t).catch(() => undefined);
  }, [id]);
  const loaded = !!a;
  useJump(loaded);
  async function run(label: string, fn: () => Promise<void>) { setErr(""); setNote(""); setBusy(label); try { await fn(); } catch (e) { setErr((e as Error).message); } setBusy(""); }
  if (!a) return <main><p className={err ? "badge bad" : "muted"}>{err || "Loading…"}</p></main>;
  if (!token) return <main><h1>Help</h1><p>Open the link your lender sent you first. This page is for the buyer only.</p><a className="btn" href={`/a/${id}`}>Open the agreement</a></main>;

  const accepted = !!a.acceptance, dec = a.currency === "tNGN" ? 100 : 100_000_000, unit = a.currency === "tNGN" ? "tNGN" : "CKB";
  const base = (v: string) => String(Math.round(Number(v) * dec));
  const ask = (topic: string, extra: Record<string, unknown> = {}) => () => api("POST", `/agreements/${id}/assist`, { token, body: { topic, language: lang, ...extra } });
  const reason = why.trim() ? { reason: why.trim() } : {};
  return (
    <main className="docked">
      <BuyerNav id={id} />
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge">AI guidance, not legal advice</span></div>
      <h1>Help with my agreement</h1>
      <p className="muted"><a href={`/a/${id}`}>{a.assetDescription}</a></p>
      <LangPicker value={lang} onChange={setLang} />
      {err && <p className="badge bad" role="alert">{err}</p>}{note && <p className="badge ok" role="status">{note}</p>}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Explain it to me</h2>
        <Assist label="Explain my agreement" lang={lang} call={ask("explain_contract")} />
        <Assist label="Why is my balance this?" lang={lang} call={ask("balance")} />
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Can I afford it?</h2>
        <div className="grid2">
          <label>I earn a day ({unit})<input type="number" min="0" step="0.01" value={earn} onChange={(e) => setEarn(e.target.value)} /></label>
          <label>My costs a day ({unit})<input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        </div>
        {earn !== "" && cost !== "" ? <Assist label="Work it out" lang={lang} call={ask("affordability", { earnings_per_day: base(earn), costs_per_day: base(cost) })} /> : <p className="muted">Fill in both. They are not saved.</p>}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Write to my lender</h2>
        <label>Reason<input maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="The bike was in the workshop" /></label>
        <label>Grace days<select value={days} onChange={(e) => setDays(e.target.value)}><option>1</option><option>2</option><option>3</option></select></label>
        <Assist label="Write a message asking for grace" lang={lang} call={ask("grace_request", { days: Number(days), ...reason })} />
        <Assist label="Write a message about a return" lang={lang} call={ask("return_request", reason)} />
        <p className="muted">These only write the words. Send the real request from the <a href={`/a/${id}/pay`}>payment page</a>.</p>
      </div>

      <div className="card" id="rights">
        <h2 style={{ marginTop: 0 }}>Rights pack</h2>
        <p>A letter to the lender, a request for a signed statement, your Protected status, and a certificate draft for a responsible person to check and sign.</p>
        <button disabled={!accepted || !!busy} onClick={() => run("pack", async () => setPack(await api<Pack>("POST", `/agreements/${id}/rights-pack`, { token, body: { language: lang } })))}>{busy === "pack" ? "Preparing…" : "Prepare my rights pack"}</button>
        {!accepted && <p className="muted">Available after you accept the agreement.</p>}
        {pack && <>
          <div className="print">{pack.documents.map((d, i) => <details key={d.id} open={i === 0} className="doc"><summary><b>{d.title}</b> <span className="badge">Draft</span></summary><p className="pre">{d.text}</p>{i === 0 && <Speak text={d.text} lang={d.language} />}</details>)}</div>
          <button className="secondary" onClick={() => { document.querySelectorAll<HTMLDetailsElement>("details.doc").forEach((x) => { x.open = true; }); print(); }}>Print or save as PDF</button>
          {pack.notes.map((n) => <p className="muted" key={n}>{n}</p>)}
        </>}
      </div>

      <div className="card" id="dispute">
        <h2 style={{ marginTop: 0 }}>Open a dispute</h2>
        <form onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget, r = String(new FormData(f).get("r")).trim();
          if (!confirm("Open a dispute? A dated record goes on CKB testnet and cannot be deleted. Your words stay private.")) return;
          run("dispute", async () => {
            const d = await api<{ txHash: string; canonical: string }>("POST", `/agreements/${id}/disputes`, { token, body: { reason: r } });
            localStorage.setItem(`titlo:dispute:${id.toLowerCase()}`, d.canonical);
            f.reset(); setNote(`Dispute recorded on CKB: ${d.txHash.slice(0, 14)}…`);
          });
        }}>
          <label>What happened?<textarea name="r" rows={3} minLength={5} maxLength={500} required /></label>
          <button className="secondary" disabled={!accepted || !!busy}>{busy === "dispute" ? "Recording on CKB (about 30 seconds)…" : "Record a dispute"}</button>
        </form>
        {pack?.disputes.map((d) => <p className="muted" key={d.id}>{new Date(d.at).toLocaleString()} {d.txHash && <a href={EXPLORER_TX + d.txHash} target="_blank" rel="noreferrer">on CKB</a>}</p>)}
      </div>

      <div className="card" id="share">
        <h2 style={{ marginTop: 0 }}>Share my history</h2>
        <label>What to show<select value={scope} onChange={(e) => setScope(e.target.value as "summary" | "full")}><option value="summary">Totals only</option><option value="full">Totals and every receipt</option></select></label>
        <label>Works for<select value={keep} onChange={(e) => setKeep(e.target.value)}><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select></label>
        <button disabled={!!busy} onClick={() => run("share", async () => { const s = await api<{ url: string }>("POST", `/agreements/${id}/share`, { token, body: { scope, expires_days: Number(keep) } }); setFresh(s.url); await loadShares(token); })}>{busy === "share" ? "Making the link…" : "I agree: make a link"}</button>
        {fresh && <><p className="mono">{fresh}</p><Qr text={fresh} label="Link to my shared history" /><button className="secondary" onClick={() => navigator.clipboard.writeText(fresh).then(() => setNote("Link copied"))}>Copy link</button></>}
        {shares.map((s) => <div className="row" key={s.id}><span>{s.scope === "full" ? "Receipts" : "Totals"}, until {new Date(s.expiresAt).toLocaleDateString()}</span><button className="chip" disabled={!!busy} onClick={() => run("revoke", async () => { await api("DELETE", `/agreements/${id}/shares/${s.id}`, { token }); setFresh(""); await loadShares(token); setNote("Link withdrawn"); })}>Withdraw</button></div>)}
        <Assist label="Write a summary for a new lender" lang={lang} call={ask("credit_summary")} />
        <p className="muted">Anyone with a link can open it until it ends or you withdraw it.</p>
      </div>
    </main>
  );
}
