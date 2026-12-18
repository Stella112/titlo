"use client";
import { useEffect, useRef, useState } from "react";

/** QR code drawn in this browser; the text is never sent anywhere. */
export function Qr({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { import("qrcode").then((q) => q.toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "L" })).then(setSvg).catch(() => setSvg("")); }, [text]);
  return svg ? <div className="qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

/** Camera scanner. Uses the browser's own detector, or jsQR where there is none (iPhone). */
export function Scan({ onCode, label = "Scan a QR code" }: { onCode: (s: string) => void; label?: string }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  async function start() {
    setErr("");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); }
    catch { setErr("The camera is not available. Paste the link instead."); return; }
    let live = true;
    stop.current = () => { live = false; stream.getTracks().forEach((t) => t.stop()); setOn(false); };
    setOn(true);
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => undefined);
    type Det = { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> };
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Det }).BarcodeDetector;
    const det = BD ? new BD({ formats: ["qr_code"] }) : null;
    const jsQR = det ? null : (await import("jsqr")).default;
    const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!;
    const end = Date.now() + 90_000;
    while (live && Date.now() < end) {
      let found: string | undefined;
      if (det) found = (await det.detect(v).catch(() => []))[0]?.rawValue;
      else if (jsQR && v.videoWidth) {
        c.width = v.videoWidth; c.height = v.videoHeight; g.drawImage(v, 0, 0);
        found = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data || undefined;
      }
      if (found) { stop.current(); onCode(found); return; }
      await new Promise((r) => setTimeout(r, 200));
    }
    stop.current();
  }
  return (
    <>
      <button className="secondary" onClick={on ? () => stop.current() : start}>{on ? "Stop scanning" : label}</button>
      <video ref={video} playsInline muted style={{ width: "100%", display: on ? "block" : "none", borderRadius: 10 }} />
      {err && <p className="badge bad" role="alert">{err}</p>}
    </>
  );
}
