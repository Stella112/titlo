"use client";
import { useEffect, useState } from "react";
import { api, saveBuyerToken } from "@/lib/api";

const KEY = "titlo:demo";

/** Gives each visitor their own small testnet agreement (capped by the API, see services/api/src/demo.ts). */
export function TryDemo() {
  const [mine, setMine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setMine(localStorage.getItem(KEY)), []);

  async function start() {
    setErr(""); setBusy(true);
    try {
      const d = await api<{ id: string; buyer_token: string }>("POST", "/demo/agreements");
      saveBuyerToken(d.id, d.buyer_token);
      localStorage.setItem(KEY, d.id);
      window.location.assign(`/a/${d.id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="card">
      <div className="badges"><span className="badge testnet">tNGN (testnet)</span><span className="badge sim">Simulated bike</span></div>
      <h2 style={{ marginTop: 0 }}>Try it as a buyer</h2>
      <p className="muted">You get your own demo motorbike: 7 days at 100 tNGN (testnet) a day. Accept with a JoyID passkey, pay from a Fiber node inside this page, and watch the simulated bike unlock.</p>
      {mine && <a className="btn" href={`/a/${mine}`}>Continue my demo</a>}
      <button className={mine ? "secondary" : undefined} onClick={start} disabled={busy}>{busy ? "Creating your agreement…" : mine ? "Start a new demo" : "Try the demo"}</button>
      {err && <p className="badge bad">{err}</p>}
      <p className="muted">No real money. Keep using this browser: your demo&apos;s key is stored only here. Demos are limited each day, and an unaccepted one expires after 24 hours.</p>
    </div>
  );
}
