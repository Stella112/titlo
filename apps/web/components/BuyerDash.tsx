"use client";
import { useEffect, useState } from "react";
import { CalendarClock, CircleCheck, CircleDashed, FileSearch, ReceiptText, Scale, Share2, TriangleAlert, Wrench } from "lucide-react";
import { TitleCard } from "@/components/TitleCard";
import { Amount, AssetIcon, KIND, percent } from "@/components/Ui";
import { api, buyerToken, EXPLORER_TX, type Agreement, type Receipt } from "@/lib/api";
import { useJump } from "@/lib/jump";

type Rec = Receipt & { agreementTx: string | null };
interface Log { receipts: Rec[]; log: import("@titlo/ckb").SignedReceiptEvent[]; log_head: string | null; lender_pubkey: string }
const day = (t: string | number) => new Date(t).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** One financed asset: ownership first, then what to pay next. The same screen serves a bike, a car or a solar kit. */
export function BuyerDash({ a }: { a: Agreement }) {
  const st = a.status, c = a.currency, token = buyerToken(a.id);
  const [log, setLog] = useState<Log | null>(null); const [logErr, setLogErr] = useState(false); const [all, setAll] = useState(false);
  const [until, setUntil] = useState<number | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; count: number; reason?: string } | null>(null);
  useEffect(() => {
    if (!token || !a.acceptance) return;
    api<Log>("GET", `/agreements/${a.id}/receipts`, { token }).then(async (r) => {
      setLog(r);
      // Checked on this device: every signed entry, in order, against the lender key in the agreement.
      if (r.log.length) { const { verifyReceiptLog } = await import("@titlo/ckb"); setCheck(await verifyReceiptLog(r.log, a.lenderCkbPubkey, a.id, r.log_head ?? undefined)); }
    }).catch(() => setLogErr(true));
    api<{ credential: { access_until: number } | null }>("GET", `/agreements/${a.id}/credential`, { token }).then((r) => setUntil(r.credential?.access_until ?? null)).catch(() => undefined);
  }, [a.id]);
  useJump(!!log || logErr);

  const pct = percent(st.total_paid, a.hpPrice), need = (a.threshold.num / a.threshold.den) * 100;
  const left = a.n - a.chain.last, pay = `/a/${a.id}/pay`, help = `/a/${a.id}/help`;
  const covered = until !== null && until > Date.now();
  const state = st.returned_at ? "Returned" : st.completed ? "Paid in full" : !a.acceptance ? "Not accepted yet" : st.protected ? "Protected" : "Active";
  const rows = [...(log?.receipts ?? [])].sort((x, y) => y.j - x.j);
  const Step = ({ done, title, children }: { done: boolean; title: string; children?: React.ReactNode }) => <li>{done ? <CircleCheck size={20} className="yes" aria-label="Done" /> : <CircleDashed size={20} className="wait" aria-label="Not yet" />}<div><p>{title}</p>{children && <small>{children}</small>}</div></li>;
  return (
    <div className="dash">
      <section className="card own" aria-label="Ownership">
        <div className="name"><AssetIcon type={a.assetType} /><div><h2>{a.assetDescription}</h2><p className="muted">{KIND[a.assetType] ?? a.assetType}</p></div><span className="badge">{state}</span></div>
        <p className="muted" style={{ margin: "20px 0 0" }}>Left to pay</p>
        <p className="hero-n"><Amount v={st.remaining} currency={c} /></p>
        <p className="cap"><span>Paid towards ownership</span><span>{pct}%</span></p>
        <div className="bar" role="img" aria-label={`${pct}% of the price paid. Protected starts at ${Math.round(need)}%.`}><i style={{ width: `${pct}%` }} /><b style={{ left: `${need}%` }} /></div>
        <p className="muted">The line marks {a.threshold.num}/{a.threshold.den} of the price, where Protected starts.</p>
        <dl className="facts"><div><dt>Total paid</dt><dd><Amount v={st.total_paid} currency={c} /></dd></div><div><dt>Contract total</dt><dd><Amount v={a.hpPrice} currency={c} /></dd></div><div><dt>Days credited</dt><dd>{st.units_credited ?? st.units_paid} of {a.n}</dd></div></dl>
      </section>

      <section className="card due" aria-label="Next payment">
        {!a.acceptance ? <><h2>Read and accept first</h2><p className="muted">Nothing is owed until you accept the agreement.</p><a className="btn" href={`/a/${a.id}`}>Review agreement</a></>
          : st.completed ? <><h2>Nothing left to pay</h2><p className="muted">Your title record and deposit are shown below.</p></>
          : st.returned_at ? <><h2>Returned</h2><p className="muted">{day(st.returned_at)}. No more payments are due.</p><a className="btn secondary" href={`${pay}#fault`}>See the return</a></>
          : <>
            <p className="muted" style={{ margin: 0 }}>Next payment</p>
            <p className="hero-n"><Amount v={a.unitPrice} currency={c} /></p>
            <p className="muted">{covered ? `Paid until ${day(until!)}` : until ? "Due now" : "Due now, for your first day"}</p>
            <div className="opts">{[1, 3, 7].filter((d) => d <= left && d >= (st.min_units_next_invoice ?? 1)).map((d) => <a key={d} href={`${pay}?days=${d}`}>{d === 1 ? "1 day" : d === 7 ? "1 week" : `${d} days`}<small><Amount v={BigInt(a.unitPrice) * BigInt(d)} currency={c} /></small></a>)}</div>
            <a className="btn" href={pay}>Make a payment</a>
            <p className="muted">You confirm on the next page. It opens the payment node on this phone.</p>
          </>}
        {BigInt(st.recovery_pending ?? "0") > 0n && <p className="note testnet">Recovery pending: <Amount v={st.recovery_pending!} currency={c} />. It is not yours until it arrives.</p>}
        {!!st.holds_pending?.length && <p className="note testnet">{st.holds_pending.length} payment(s) held, not taken yet.</p>}
      </section>

      {a.acceptance && <nav className="acts full" aria-label="Agreement actions">
        <a href={`/a/${a.id}`}><FileSearch size={20} aria-hidden="true" />My agreement</a>
        <a href={`${help}#rights`}><Scale size={20} aria-hidden="true" />My rights</a>
        {!st.completed && !st.returned_at && <><a href={`${pay}#fault`}><Wrench size={20} aria-hidden="true" />Report a fault</a><a href={`${pay}#grace`}><CalendarClock size={20} aria-hidden="true" />Ask for grace</a></>}
        <a href={`${help}#dispute`}><TriangleAlert size={20} aria-hidden="true" />Open a dispute</a>
        <a href={`${help}#share`}><Share2 size={20} aria-hidden="true" />Share my history</a>
      </nav>}

      {a.acceptance && <section className="card" id="receipts">
        <div className="head-row"><h2 style={{ margin: 0 }}>Receipts</h2>{rows.length > 4 && <button className="chip" onClick={() => setAll(!all)}>{all ? "Show fewer" : `View all ${rows.length}`}</button>}</div>
        {check && <p className={`note ${check.ok ? "ok" : "bad"}`} role="status">{check.ok ? `Checked on this device: ${check.count} signed entries, none missing or changed.` : `Problem in the payment record: ${check.reason}`}</p>}
        {logErr ? <p className="note bad" role="alert">Receipts could not be loaded. Reload to try again.</p> : !log ? <p className="muted" role="status">Loading receipts…</p>
          : rows.length === 0 ? <p className="muted">No payments yet. Your first receipt appears here as soon as a payment settles.</p>
          : <ul className="list">{(all ? rows : rows.slice(0, 4)).map((r) => <li key={r.paymentHash}><ReceiptText size={20} className="wait" aria-hidden="true" /><div><p>{r.units === 1 ? `Day ${r.j}` : `Days ${r.j - r.units + 1} to ${r.j}`}</p><small>{day(r.paidAt)}{r.agreementTx && r.link && <> · <a href={`/verify?a=${r.agreementTx}&j=${r.j}&x=${r.link}`}>Verify</a></>}</small></div><Amount v={r.amount} currency={c} /></li>)}</ul>}
      </section>}

      <section className="card">
        <h2>Ownership passport</h2>
        <ul className="list steps">
          <Step done={!!a.acceptance} title="Agreement accepted">{a.acceptance && day(a.acceptance.at)}</Step>
          <Step done={!!a.onchain.agreementTx} title="Terms recorded publicly">{a.onchain.agreementTx && <a href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer">See the record</a>}</Step>
          <Step done={st.protected} title={`Protected at ${a.threshold.num}/${a.threshold.den} of the price`}>{a.assetType === "bike" || a.assetType === "car" ? "From then the lender generally needs a court order to take it back." : "Shows progress. The Hire-Purchase Act probably does not cover these goods."}</Step>
          <Step done={st.completed} title="Paid in full">Then the title record and deposit can be released to you.</Step>
        </ul>
        <a className="btn secondary" href={`/p/${a.id}`}>Public ownership page</a>
      </section>

      {a.acceptance && <div className="full"><TitleCard id={a.id} paid={st.completed} /></div>}
      <section className="card full"><div className="head-row"><div><h2 style={{ margin: 0 }}>Contract check</h2><p className="muted" style={{ margin: "4px 0" }}>Compare what a contract says with what it really costs, before you sign. Not legal advice.</p></div><a className="btn secondary" style={{ width: "auto" }} href="/check">Check a contract</a></div></section>
      <details className="card full"><summary>Technical details</summary>
        <div className="row"><span>Agreement ID</span><span className="mono">{a.id}</span></div>
        <div className="row"><span>First link on CKB (x0)</span><span className="mono">{a.x0}</span></div>
        {rows[0] && <div className="row"><span>Latest Fiber payment hash</span><span className="mono">{rows[0].paymentHash}</span></div>}
        <p className="muted"><a href={`/sim/${a.assetType === "solar" ? "solar" : "bike"}/${a.id}`}>Open the {a.assetType === "solar" ? "solar device" : "bike controller"}</a> <span className="badge sim">Simulated</span></p>
      </details>
    </div>
  );
}
