"use client";
import { use, useEffect, useState } from "react";
import { api, type Agreement } from "@/lib/api";
import { applyDayPass, bc, bikeMode, initBike, loadBike, submitLink, type BikeState } from "@/lib/bike";

export default function BikeSim({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [s, setS] = useState<BikeState | null>(null);
  const [link, setLink] = useState("");
  const [j, setJ] = useState("");
  const [msg, setMsg] = useState("");
  const [passText, setPassText] = useState("");
  useEffect(() => {
    api<Agreement>("GET", `/agreements/${id}`).then((a) => setS(initBike({ id: a.id, x0: a.x0, n: a.n, lenderPubkey: a.lenderCkbPubkey }))).catch((e) => setMsg(e.message));
    const ch = bc(); const on = () => setS(loadBike(id));
    ch?.addEventListener("message", on);
    const t = setInterval(on, 5000);
    return () => { ch?.removeEventListener("message", on); clearInterval(t); };
  }, [id]);
  async function enter() {
    const v = await submitLink(id, link.trim(), Number(j));
    setMsg(v.ok ? `Accepted: verified with ${v.hashes} SHA-256 hashes` : `Rejected: ${v.reason}`);
    setS(loadBike(id));
  }
  async function enterPass() {
    let p; try { p = JSON.parse(passText); } catch { setMsg("Rejected: day pass is not valid JSON"); return; }
    const v = await applyDayPass(id, p);
    setMsg(v.ok ? "Accepted: lender-signed day pass verified" : `Rejected: ${v.reason}`);
    setS(loadBike(id));
  }
  const mode = s ? bikeMode(s) : "locked";
  return (
    <main>
      <div className="badges"><span className="badge sim">Simulated</span><span className="badge testnet">Testnet</span></div>
      <h1>Bike controller</h1>
      <div className="card" style={{ textAlign: "center" }}>
        <div className="bike">🏍️</div>
        <p className="big">{mode === "unlocked-forever" ? "Unlocked permanently" : mode === "unlocked" ? "Unlocked" : mode === "day-pass" ? "Unlocked (day pass)" : mode === "grace" ? "Grace period" : "Locked"}</p>
        {s && <p className="muted">Last verified link j={s.jLast} of {s.n}{s.paidUntil > 0 ? ` · paid until ${new Date(s.paidUntil).toLocaleString()}` : ""}</p>}
      </div>
      <div className="card">
        <p className="muted">The controller stores only the last verified link. A new receipt is accepted only if hashing it down reaches that link (≤ 2000 hashes). No server is trusted.</p>
        <input placeholder="Receipt link 0x…" value={link} onChange={(e) => setLink(e.target.value)} />
        <input placeholder="Link index j" inputMode="numeric" value={j} onChange={(e) => setJ(e.target.value)} />
        <button onClick={enter} disabled={!link || !j}>Enter receipt</button>
        {msg && <p className={msg.startsWith("Accepted") ? "badge ok" : "badge bad"}>{msg}</p>}
      </div>
      <div className="card">
        <p className="muted">Day pass: a grace day signed by the lender&apos;s key (checked against the lender key stored in the controller).</p>
        <input placeholder='Day pass JSON {"agreement_id":…,"lender_sig":…}' value={passText} onChange={(e) => setPassText(e.target.value)} />
        <button className="secondary" onClick={enterPass} disabled={!passText}>Enter day pass</button>
      </div>
      {s && <p className="muted mono">x_last {s.xLast}</p>}
      {s?.passUntil ? <p className="muted">Day pass until {new Date(s.passUntil).toLocaleString()}</p> : null}
    </main>
  );
}
