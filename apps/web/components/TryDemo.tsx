"use client";
import { useEffect, useState } from "react";
import { api, lenderTokenKey, saveBuyerToken } from "@/lib/api";

const KEY = "titlo:demo";

/** Gives each visitor their own small testnet agreement (capped by the API, see services/api/src/demo.ts). */
export function TryDemo({ hero }: { hero?: boolean }) {
  const [mine, setMine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setMine(localStorage.getItem(KEY)), []);

  async function start(asset: "bike" | "solar") {
    setErr(""); setBusy(true);
    try {
      const d = await api<{ id: string; buyer_token: string; lender_token?: string }>("POST", "/demo/agreements", { body: { asset } });
      saveBuyerToken(d.id, d.buyer_token);
      if (d.lender_token) localStorage.setItem(lenderTokenKey(d.id), d.lender_token);
      localStorage.setItem(KEY, d.id);
      window.location.assign(`/a/${d.id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  if (hero) return <>{mine ? <a className="btn" href={`/a/${mine}`}>Continue my demo</a> : <button onClick={() => start("bike")} disabled={busy}>{busy ? "Making your demo…" : "Try it: buy a demo bike"}</button>}{err && <p className="note bad" role="alert">{err}</p>}</>;
  return (
    <div className="card demo">
      <div className="badges"><span className="badge testnet">tNGN (testnet), not redeemable</span><span className="badge sim">Simulated devices</span></div>
      <h2>Choose your demo</h2>
      <p className="muted">Each visitor gets their own: 7 days at 100 tNGN (testnet) a day.</p>
      {mine && <a className="btn" href={`/a/${mine}`}>Continue my demo</a>}
      {mine && <a className="btn secondary" href={`/lender?demo=${mine}`}>See my demo as the lender</a>}
      <button className={mine ? "secondary" : undefined} onClick={() => start("bike")} disabled={busy}>{busy ? "Creating your agreement…" : mine ? "New motorbike demo" : "Try the motorbike demo"}</button>
      <button className="secondary" onClick={() => start("solar")} disabled={busy}>{mine ? "New solar kit demo" : "Try the solar kit demo"}</button>
      {err && <p className="note bad" role="alert">{err}</p>}
      <p className="muted">No real money. Keep using this browser: your demo&apos;s key is stored only here. Demos are limited each day, and an unaccepted one expires after 24 hours.</p>
    </div>
  );
}
