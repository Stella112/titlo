"use client";
// Usage batches (C34) and care steps (C35). Paid from the same phone node, kept apart from the instalments.
import { useEffect, useRef, useState } from "react";
import { meterLink, plainInvoiceProblems, type Hex32, type ParsedInvoice } from "@titlo/core";
import type { MeterState, SignedMeterSession } from "@titlo/ckb";
import { api, money, type Agreement } from "@/lib/api";
import { hex, type FiberNode } from "@/lib/fiber";
import type { PinnedTerms } from "@/lib/guard";
import { lenderState } from "@/lib/lender";

interface Batch { session_id: Hex32; unit: string; units: number; used: number; payment: string; payment_hash: string; amount: string; session: SignedMeterSession | null }
interface Meters { meter_id: string; unit: string; unit_price: string; batches: Batch[] }
interface Step { n: number; label: string; amount: string; state: string; payment_hash: string | null; decide_by: string | null; reason: string | null }
interface Order { id: string; title: string; steps: Step[] }
interface Props { id: string; a: Agreement; token: string; node: FiberNode; terms: () => Promise<PinnedTerms>; hints: () => Promise<unknown[] | undefined>; log: (s: string) => void; after: () => Promise<unknown>; disabled: boolean }
const rand = () => ("0x" + Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")) as Hex32;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WORDS: Record<string, string> = { Unpaid: "not paid", Open: "not paid", Received: "held, not taken", Paid: "taken", Cancelled: "given back", Expired: "given back" };

export function SidePay(p: Props) {
  const { id, a, token } = p;
  const [m, setM] = useState<Meters | null>(null);
  const [care, setCare] = useState<Order[]>([]);
  const [meter, setMeter] = useState<MeterState | null>(null);
  const [back, setBack] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const on = useRef(true);
  const K = `titlo:meter:${id.toLowerCase()}`, S = (sid: string) => `titlo:meter-secret:${sid}`;
  const save = (x: MeterState) => { localStorage.setItem(K, JSON.stringify(x)); setMeter(x); };

  async function load() {
    const [x, c] = await Promise.all([api<Meters>("GET", `/agreements/${id}/meter`, { token }), api<{ orders: Order[] }>("GET", `/agreements/${id}/care`, { token })]);
    if (!on.current) return x;
    setM(x); setCare(c.orders);
    const { meterLoad, newMeter } = await import("@titlo/ckb");
    const saved = localStorage.getItem(K);
    let dev = saved ? (JSON.parse(saved) as MeterState) : newMeter(id, x.meter_id, a.lenderCkbPubkey);
    for (const b of x.batches) if (b.session && b.session.seq > dev.lastSeq) { const r = await meterLoad(dev, b.session); if (r.ok) { dev = r.state; p.log(`meter loaded ${b.units} ${b.unit}: provider's signature checked`); } else p.log(`meter refused a batch: ${r.reason}`); }
    save(dev);
    // "Given back" is only said once this phone's own node confirms it.
    for (const s of c.orders.flatMap((o) => o.steps)) if (s.payment_hash && (s.state === "Cancelled" || s.state === "Expired"))
      p.node.invokeCommand("get_payment", [{ payment_hash: s.payment_hash }]).then((r) => setBack((v) => ({ ...v, [s.payment_hash!]: r.status === "Failed" }))).catch(() => undefined);
    return x;
  }
  useEffect(() => { on.current = true; load().catch(() => undefined); const t = setInterval(() => load().catch(() => undefined), 10_000); return () => { on.current = false; clearInterval(t); }; }, [id]);

  async function pay(i: { invoice: string; payment_hash: string; amount: string }, amount: bigint, mentions: string[]) {
    const t = await p.terms();
    let inv: ParsedInvoice; try { inv = (await p.node.invokeCommand("parse_invoice", [{ invoice: i.invoice }])).invoice; } catch { throw new Error("Not paid. The invoice is damaged."); }
    const bad = plainInvoiceProblems(inv, { payee: t.lenderNode, amount, udt: t.udt, paymentHash: i.payment_hash, mentions });
    const who = await lenderState(t.lenderKey, t.lenderNode); if (who.state === "not") bad.push(who.reason);
    if (bad.length) throw new Error(`Not paid. This invoice is not the one you asked for: ${bad.join("; ")}.`);
    const h = await p.hints(), req = { invoice: i.invoice, max_fee_amount: hex(a.currency === "tNGN" ? 500n : 10_000_000n), ...(h?.length ? { hop_hints: h } : {}) };
    const q = await p.node.invokeCommand("send_payment", [{ ...req, dry_run: true }]);
    p.log(`invoice checked; route fee ${money(BigInt(q.fee ?? "0x0"), a.currency)}`);
    await p.node.invokeCommand("send_payment", [req]);
  }
  const run = (label: string, f: () => Promise<void>) => async () => { setErr(""); setMsg(""); setBusy(label); try { await f(); } catch (e) { setErr((e as Error).message); } await load().catch(() => undefined); setBusy(""); };

  const buy = (units: number) => run(`Paying for ${units} ${m!.unit}… keep this screen open`, async () => {
    const sid = rand(), secret = rand(), root = await meterLink(secret, sid, units, 0);
    localStorage.setItem(S(sid), JSON.stringify({ secret, units }));
    const b = await api<Batch & { invoice: string }>("POST", `/agreements/${id}/meter`, { token, body: { session_id: sid, root, units } });
    await pay(b, BigInt(units) * BigInt(m!.unit_price), [`Titlo usage ${id.slice(0, 10)} ${units}`, root.slice(0, 18)]);
    for (let i = 0; i < 40; i++) {
      const x = await api<Batch>("GET", `/agreements/${id}/meter/${sid}`, { token });
      if (x.session) { await p.after(); await load(); setMsg(`${units} ${m!.unit} added to the meter.`); return; }
      if (x.payment === "Cancelled" || x.payment === "Expired") throw new Error("The payment was cancelled. Nothing was taken.");
      await wait(1000);
    }
    throw new Error("The payment is on its way. The units appear here when it arrives; if it does not, the money comes back.");
  });
  const current = meter && m ? m.batches.find((b) => { const x = meter.batches[b.session_id]; return x && x.used < x.units && localStorage.getItem(S(b.session_id)); }) : undefined;
  const left = meter ? Object.values(meter.batches).reduce((n, b) => n + b.units - b.used, 0) : 0;
  const use = (replay = false) => run("Using 1 unit…", async () => {
    const { meterSpend } = await import("@titlo/ckb");
    const sid = replay ? Object.keys(meter!.batches).find((x) => meter!.batches[x]!.used > 0 && localStorage.getItem(S(x)))! : current!.session_id;
    const st = meter!.batches[sid]!, { secret, units } = JSON.parse(localStorage.getItem(S(sid))!) as { secret: Hex32; units: number };
    const k = replay ? st.used : st.used + 1, link = await meterLink(secret, sid as Hex32, units, k);
    const r = await meterSpend(meter!, sid, k, link); // the meter decides by itself, without a connection
    if (!r.ok) { if (replay) { setMsg(`The meter refused: ${r.reason}.`); return; } throw new Error(`The meter refused: ${r.reason}.`); }
    save(r.state);
    await api("POST", `/agreements/${id}/meter/${sid}/usage`, { token, body: { k, link } }).catch(() => p.log("usage not reported yet; the meter keeps count without a connection"));
  });
  const payStep = (o: Order, s: Step) => run(`Paying for "${s.label}"… keep this screen open`, async () => {
    const i = await api<{ invoice: string; payment_hash: string; amount: string }>("POST", `/agreements/${id}/care/${o.id}/steps/${s.n}/invoice`, { token });
    await pay(i, BigInt(s.amount), [`Titlo care ${id.slice(0, 10)} ${o.id.slice(0, 8)} step ${s.n}`]);
    for (let n = 0; n < 40; n++) { const c = await api<{ orders: Order[] }>("GET", `/agreements/${id}/care`, { token }); if (c.orders.find((x) => x.id === o.id)?.steps[s.n - 1]?.state === "Received") { setMsg("Held. The lender takes it only when the work is done."); await p.after(); return; } await wait(1000); }
  });
  if (!m) return null;
  const off = p.disabled || !!busy;
  return (
    <>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Pay to use</h2>
        <div className="badges"><span className="badge sim">Simulated</span> meter</div>
        <p className="big">{left} {m.unit} left</p>
        <p className="muted">One payment buys a batch at {money(m.unit_price, a.currency)} per {m.unit}. Only this phone can release the units, so nobody can make up your usage. This does not count toward owning the {a.assetType === "solar" ? "kit" : a.assetType}.</p>
        <div className="grid2"><button disabled={off} onClick={buy(5)}>5 {m.unit}<br /><small>{money(5n * BigInt(m.unit_price), a.currency)}</small></button><button disabled={off} onClick={buy(20)}>20 {m.unit}<br /><small>{money(20n * BigInt(m.unit_price), a.currency)}</small></button></div>
        {current && <button className="secondary" disabled={off} onClick={use()}>Use 1 {m.unit}</button>}
        {meter && Object.entries(meter.batches).some(([x, b]) => b.used > 0 && localStorage.getItem(S(x))) && <button className="secondary" disabled={off} onClick={use(true)}>Safety test: use the same unit twice</button>}
      </div>
      {care.map((o) => {
        const next = o.steps.find((s) => !["Received", "Paid"].includes(s.state));
        return (
          <div className="card" key={o.id}>
            <h2 style={{ marginTop: 0 }}>{o.title}</h2>
            <p className="muted">You pay step by step. Each payment is held until the lender confirms that step; steps not done are given back.</p>
            {o.steps.map((s) => <div className="row" key={s.n}><span>{s.n}. {s.label}</span><span>{money(s.amount, a.currency)} · {s.payment_hash && (s.state === "Cancelled" || s.state === "Expired") && back[s.payment_hash] !== true ? "recovery pending" : WORDS[s.state] ?? s.state}</span></div>)}
            {next && <button disabled={off} onClick={payStep(o, next)}>Pay step {next.n}: {money(next.amount, a.currency)}</button>}
          </div>
        );
      })}
      {busy && <p className="muted" role="status">{busy}</p>}
      {msg && <p className="badge ok" role="status">{msg}</p>}
      {err && <p className="badge bad" role="alert">{err}</p>}
    </>
  );
}
