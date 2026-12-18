"use client";
import { useEffect, useState } from "react";
import { api, ckb, tngn } from "@/lib/api";

interface S { scheme_id: string; riders: number; protected: number; completed: number; returned: number; behind: number; disputes: number; refused_attempts: number; by_asset: Record<string, number>; collected: { tngn_units: string; ckb_shannons: string } }
export default function UnionPage() {
  const [s, setS] = useState<S | null>(null);
  const [id, setId] = useState("demo-riders");
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  const load = (i = id, k = key) => api<S>("GET", `/schemes/${i}/summary`, { token: k || undefined }).then((x) => { setS(x); setErr(""); })
    .catch((e) => { setS(null); setErr(e.code === "not_authorised" ? "This scheme needs its key." : e.message); });
  useEffect(() => { load("demo-riders", ""); }, []);
  const tile = (n: number, label: string) => <div className="card"><div className="big">{n}</div><div className="muted">{label}</div></div>;
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Union and scheme totals</h1>
      <p className="muted">Totals only. No rider, agreement or payment can be opened from here.</p>
      {err && <p className="badge bad" role="alert">{err}</p>}
      {s && <>
        <h2>{s.scheme_id === "demo-riders" ? "Demo riders (public)" : s.scheme_id}</h2>
        <div className="tiles">{tile(s.riders, "Agreements")}{tile(s.protected, "Protected")}{tile(s.behind, "Behind on payments")}{tile(s.disputes, "Disputes")}{tile(s.refused_attempts, "Refused-payment claims")}{tile(s.completed, "Fully paid")}</div>
        <div className="card">
          {Object.entries(s.by_asset).map(([k, n]) => <div className="row" key={k}><span>{k === "bike" ? "Motorbikes" : k === "solar" ? "Solar kits" : k}</span><span>{n}</span></div>)}
          <div className="row"><span>Returned</span><span>{s.returned}</span></div>
          <div className="row"><span>Paid by buyers, with deposits</span><span>{tngn(s.collected.tngn_units)}{BigInt(s.collected.ckb_shannons) > 0n && <><br />{ckb(s.collected.ckb_shannons)}</>}</span></div>
        </div>
      </>}
      <details className="card"><summary>Open another scheme</summary>
        <form onSubmit={(e) => { e.preventDefault(); load(); }}>
          <label>Scheme name<input value={id} onChange={(e) => setId(e.target.value.trim())} /></label>
          <label>Scheme key<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} /></label>
          <button>Open</button>
        </form>
      </details>
    </main>
  );
}
