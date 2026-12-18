"use client";
import { useEffect, useState } from "react";

export type Lang = "en" | "pcm" | "yo" | "ha";
export const LANGS: [Lang, string][] = [["en", "English"], ["pcm", "Pidgin"], ["yo", "Yoruba"], ["ha", "Hausa"]];
const LKEY = "titlo:lang";
export function useLang(): [Lang, (l: Lang) => void] {
  const [l, set] = useState<Lang>("en");
  useEffect(() => { const s = localStorage.getItem(LKEY); if (LANGS.some(([x]) => x === s)) set(s as Lang); }, []);
  return [l, (x) => { localStorage.setItem(LKEY, x); set(x); }];
}
export function LangPicker({ value, onChange }: { value: Lang; onChange: (l: Lang) => void }) {
  return <label>Language<select value={value} onChange={(e) => onChange(e.target.value as Lang)}>{LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>;
}

/** Reads text aloud with the phone's own voices. Says so when the phone has no voice for the language. */
export function Speak({ text, lang }: { text: string; lang: Lang }) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); }, []);
  async function go() {
    if (typeof speechSynthesis === "undefined") { setNote("This browser cannot read aloud. The text is above."); return; }
    if (on) { speechSynthesis.cancel(); setOn(false); return; }
    let v = speechSynthesis.getVoices();
    if (!v.length) { await new Promise<void>((r) => { const t = setTimeout(r, 1500); speechSynthesis.addEventListener("voiceschanged", () => { clearTimeout(t); r(); }, { once: true }); }); v = speechSynthesis.getVoices(); }
    const pick = (p: string) => v.find((x) => x.lang.toLowerCase().replace("_", "-").startsWith(p));
    const voice = lang === "yo" ? pick("yo") : lang === "ha" ? pick("ha") : lang === "pcm" ? pick("pcm") ?? pick("en-ng") ?? pick("en") : pick("en-ng") ?? pick("en");
    if (!voice) { setNote(`This phone has no ${LANGS.find(([k]) => k === lang)![1]} voice. The text is above.`); return; }
    setNote(lang === "pcm" && !voice.lang.toLowerCase().startsWith("pcm") ? "Read by an English voice." : "");
    speechSynthesis.cancel();
    setOn(true);
    const parts = text.replace(/0x[0-9a-f]{16,}/gi, (h) => h.slice(0, 8)).match(/[^.!?\n]+[.!?]?/g) ?? [];
    parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p); u.voice = voice; u.lang = voice.lang; u.rate = 0.95; if (i === parts.length - 1) u.onend = () => setOn(false); u.onerror = () => setOn(false); speechSynthesis.speak(u); });
  }
  return <><button className="secondary" onClick={go}>{on ? "Stop reading" : "Read aloud"}</button>{note && <p className="muted" role="status">{note}</p>}</>;
}

interface Reply { text: string; disclaimer: string; method: string }
/** One AI wording request: button, text, read aloud, copy. */
export function Assist({ label, lang, call }: { label: string; lang: Lang; call: () => Promise<Reply> }) {
  const [r, setR] = useState<{ d: Reply; lang: Lang } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  async function go() { setErr(""); setR(null); setCopied(false); setBusy(true); try { setR({ d: await call(), lang }); } catch (e) { setErr((e as Error).message); } setBusy(false); }
  return (
    <div>
      <button className="secondary" disabled={busy} onClick={go}>{busy ? "Writing… (about 10 seconds)" : label}</button>
      {err && <p className="badge bad" role="alert">{err}</p>}
      {r && <div aria-live="polite"><p className="pre">{r.d.text}</p><Speak text={r.d.text} lang={r.lang} />
        <button className="secondary" onClick={() => navigator.clipboard.writeText(r.d.text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        <p className="muted">{r.d.disclaimer}. {r.d.method}{r.lang !== "en" ? " This translation has not been checked by a native speaker." : ""}</p></div>}
    </div>
  );
}
