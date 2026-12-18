"use client";
import { Lightbulb, LightbulbOff } from "lucide-react";
import { use, useEffect, useState } from "react";
import { api, buyerToken } from "@/lib/api";

interface Device { until: number; permanent: boolean }
interface Codes { codes: { key: string; code: string; kind: "add_days" | "lock" | "unlock_forever"; days: number; at: string }[]; device: Device }

export default function SolarSim({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [s, setS] = useState<Codes | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const load = () => {
    const t = buyerToken(id);
    if (!t) { setMsg({ ok: false, message: "Open this from your own agreement: your buyer key is missing in this browser." }); return; }
    api<Codes>("GET", `/agreements/${id}/solar`, { token: t }).then(setS).catch((e) => setMsg({ ok: false, message: e.message }));
  };
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [id]);
  async function enter(c: string) {
    try {
      const r = await api<{ ok: boolean; message: string }>("POST", `/agreements/${id}/solar/code`, { token: buyerToken(id)!, body: { code: c.replace(/\s/g, "") } });
      setMsg(r); if (r.ok) setCode("");
      load();
    } catch (e) { setMsg({ ok: false, message: (e as Error).message }); }
  }
  const on = !!s && (s.device.permanent || s.device.until > Date.now());
  return (
    <main>
      <div className="badges"><span className="badge sim">Simulated</span><span className="badge testnet">Testnet</span></div>
      <h1>Solar home kit</h1>
      <div className="card" style={{ textAlign: "center" }}>
        <div className={on ? "device on" : "device"}>{on ? <Lightbulb size={44} strokeWidth={1.5} aria-hidden="true" /> : <LightbulbOff size={44} strokeWidth={1.5} aria-hidden="true" />}</div>
        <p className="big">{s?.device.permanent ? "On for good" : on ? "On" : "Off"}</p>
        {s && !s.device.permanent && s.device.until > 0 && <p className="muted">{on ? "Runs until" : "Stopped"} {new Date(s.device.until).toLocaleString()}</p>}
      </div>
      <div className="card">
        <label htmlFor="code">Enter a 9-digit code</label>
        <input id="code" inputMode="numeric" autoComplete="off" maxLength={11} value={code} onChange={(e) => setCode(e.target.value)} />
        <button onClick={() => enter(code)} disabled={code.replace(/\s/g, "").length < 9}>Enter code</button>
        {msg && <p role="status" className={msg.ok ? "badge ok" : "badge bad"}>{msg.message}</p>}
      </div>
      <h2>Your codes</h2>
      {s?.codes.length === 0 && <p className="muted">No codes yet. You get one after each payment.</p>}
      {[...(s?.codes ?? [])].reverse().map((c) => (
        <div className="card" key={c.key}>
          <div className="row"><span>{c.kind === "add_days" ? `${c.days} day(s)` : c.kind === "lock" ? "Product returned" : "Fully paid"}</span><b className="mono">{c.code.replace(/(\d{3})(?=\d)/g, "$1 ")}</b></div>
          <button className="secondary" onClick={() => enter(c.code)}>Enter this code</button>
        </div>
      ))}
      <p className="muted">These are OpenPAYGO Token codes, the open standard used by pay-as-you-go solar kits. A code carries days of use. Your proof of payment is still the receipt.</p>
      <a className="btn" href={`/a/${id}/pay`}>Pay instalments</a>
    </main>
  );
}
