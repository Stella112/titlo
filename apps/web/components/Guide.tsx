"use client";
import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
const STEPS = ["Sign", "Get ready", "Pay a day", "Unlocked"];
/** Where the buyer is in the four steps. `at` is the current step, 1 to 4; 5 means all done. */
export function Guide({ at }: { at: number }) {
  return <ol className="guide" aria-label="Your steps">{STEPS.map((s, i) => <li key={s} className={i + 1 < at ? "done" : i + 1 === at ? "now" : ""} aria-current={i + 1 === at ? "step" : undefined}><i>{i + 1 < at ? <Check size={16} strokeWidth={3} aria-label="Done" /> : i + 1}</i>{s}</li>)}</ol>;
}
/** The one-time setup, in plain words, with a running clock so a long wait does not look stuck. */
export function Setup({ stage }: { stage: number }) {
  const [s, setS] = useState(0);
  useEffect(() => { const t0 = Date.now(), t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000); return () => clearInterval(t); }, []);
  const L = ["Starting your wallet on this phone", "Adding free test money", "Opening your payment line"];
  return <div role="status"><h2>Getting ready to pay</h2>
    <ul className="list">{L.map((x, i) => <li key={x}>{i + 1 < stage ? <Check size={20} className="yes" aria-label="Done" /> : i + 1 === stage ? <LoaderCircle size={20} className="spin" aria-label="Working" /> : <span className="dot" />}<div><p>{x}</p>{i === 2 && i + 1 === stage && <small>This is the slow part, usually 2 to 3 minutes.</small>}</div></li>)}</ul>
    <p className="note testnet"><b>Keep this page open.</b> Don&apos;t lock your phone or switch apps. It only happens once. <span aria-hidden="true">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span></p></div>;
}
