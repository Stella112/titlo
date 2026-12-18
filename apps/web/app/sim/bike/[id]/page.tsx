"use client";
import { Motorbike } from "lucide-react";
import { use, useEffect, useState } from "react";
import { api, type Agreement } from "@/lib/api";
import { applyCredential, applyDayPass, bc, bikeMode, initBike, loadBike, setMoving, type BikeState } from "@/lib/bike";

export default function BikeSim({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [s, setS] = useState<BikeState | null>(null);
  const [credText, setCredText] = useState("");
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
    let c; try { c = JSON.parse(credText); } catch { setMsg("Rejected: credential is not valid JSON"); return; }
    const v = await applyCredential(id, c);
    setMsg(v.ok ? "Accepted: lender-signed access credential verified" : `Rejected: ${v.reason}`);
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
        <div className={mode === "locked" ? "device" : "device on"}><Motorbike size={44} strokeWidth={1.5} aria-hidden="true" /></div>
        <p className="big">{mode === "unlocked-forever" ? "Unlocked permanently" : mode === "unlocked" ? "Unlocked" : mode === "day-pass" ? "Unlocked (day pass)" : mode === "grace" ? "Grace period" : mode === "lock-when-stopped" ? "Will lock when stopped" : "Locked"}</p>
        <button className="secondary" disabled={mode === "locked"} onClick={() => setS(setMoving(id, !s?.moving))}>{s?.moving ? "Stop the bike" : "Ride the bike"}</button>
        <p className="muted">{s?.moving ? "Moving. The controller never locks a moving bike." : "Stopped."}</p>
        {s && <p className="muted">Credited {s.jLast} of {s.n} days{s.paidUntil > 0 ? ` · access until ${new Date(s.paidUntil).toLocaleString()}` : ""}</p>}
      </div>
      <div className="card">
        <p className="muted">The controller unlocks only for an access credential signed by the lender key stored at pairing. The lender issues one only after a payment has settled and been reconciled (refunds deducted). A raw receipt proves a payment to the verifier but does not unlock the device.</p>
        <input placeholder='Access credential JSON {"v":"titlo-access-v1",…}' value={credText} onChange={(e) => setCredText(e.target.value)} />
        <button onClick={enter} disabled={!credText}>Enter credential</button>
        {msg && <p className={msg.startsWith("Accepted") ? "badge ok" : "badge bad"}>{msg}</p>}
      </div>
      <div className="card">
        <p className="muted">Day pass: a grace day signed by the lender&apos;s key (checked against the lender key stored in the controller).</p>
        <input placeholder='Day pass JSON {"agreement_id":…,"lender_sig":…}' value={passText} onChange={(e) => setPassText(e.target.value)} />
        <button className="secondary" onClick={enterPass} disabled={!passText}>Enter day pass</button>
      </div>
      {s?.passUntil ? <p className="muted">Day pass until {new Date(s.passUntil).toLocaleString()}</p> : null}
    </main>
  );
}
