"use client";
import { useEffect, useState } from "react";
import { ckb, money, EXPLORER_TX } from "@/lib/api";

type Result = Awaited<ReturnType<typeof import("@titlo/ckb").verifyReceipt>>;

export default function VerifyPage() {
  const [agTx, setAgTx] = useState("");
  const [link, setLink] = useState("");
  const [j, setJ] = useState("");
  const [anchors, setAnchors] = useState<{ tx: string; s: string }[]>([]);
  const [protTx, setProtTx] = useState("");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [scan, setScan] = useState(false);

  async function load(qs: string) {
    const { receiptFromParams } = await import("@titlo/ckb");
    const r = receiptFromParams(qs.includes("?") ? qs.slice(qs.indexOf("?")) : qs);
    if (!r) { setErr("Not a Titlo receipt link"); return false; }
    setAgTx(r.a); setLink(r.x); setJ(String(r.j)); setAnchors(r.an ?? []); setProtTx(r.p ?? "");
    return r;
  }
  useEffect(() => {
    if (location.search) load(location.search).then((r) => { if (r) void run(r.a, r.x, r.j, r.an ?? [], r.p ?? ""); });
  }, []);

  async function run(a = agTx, x = link, jj: number | string = j, an = anchors, p = protTx) {
    setBusy(true); setErr(""); setRes(null);
    try {
      const { ccc } = await import("@ckb-ccc/core");
      const { verifyReceipt } = await import("@titlo/ckb");
      // Verified in this browser against a public CKB testnet node — the Titlo server is not involved.
      const out = await verifyReceipt(new ccc.ClientPublicTestnet(), { agreementTx: a.trim(), link: x.trim(), j: Number(jj), anchors: an.map((v) => ({ tx: v.tx, salt: v.s })), ...(p ? { protectedTx: p } : {}) });
      setRes(out);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function scanQr() {
    setErr("");
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!BD) { setErr("QR scanning is not supported in this browser — paste the receipt link instead."); return; }
    setScan(true);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = document.getElementById("cam") as HTMLVideoElement;
    v.srcObject = stream; await v.play();
    const det = new BD({ formats: ["qr_code"] });
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); setScan(false); };
    for (let i = 0; i < 300; i++) {
      const codes = await det.detect(v).catch(() => []);
      if (codes[0]) { stop(); const r = await load(codes[0].rawValue); if (r) run(r.a, r.x, r.j, r.an ?? [], r.p ?? ""); return; }
      await new Promise((r) => setTimeout(r, 200));
    }
    stop();
  }

  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">CKB testnet</span></div>
      <h1>Verify a receipt</h1>
      <p className="muted">Checks a Titlo instalment receipt against the lender-signed agreement recorded on CKB. Runs in your browser against a public CKB node; it does not ask the Titlo server.</p>
      <div className="card">
        <input placeholder="Paste a receipt link (…/verify?a=…&j=…&x=…)" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button className="secondary" disabled={!paste} onClick={async () => { const r = await load(paste); if (r) run(r.a, r.x, r.j, r.an ?? [], r.p ?? ""); }}>Verify pasted link</button>
        <button className="secondary" onClick={scanQr} disabled={scan}>{scan ? "Scanning…" : "Scan receipt QR"}</button>
        <video id="cam" playsInline muted style={{ width: "100%", display: scan ? "block" : "none", borderRadius: 10 }} />
      </div>
      <div className="card">
        <input placeholder="Agreement transaction hash 0x…" value={agTx} onChange={(e) => setAgTx(e.target.value)} />
        <input placeholder="Receipt (payment preimage) 0x…" value={link} onChange={(e) => setLink(e.target.value)} />
        <input placeholder="Instalment index j" inputMode="numeric" value={j} onChange={(e) => setJ(e.target.value)} />
        <button disabled={busy || !agTx || !link || j === ""} onClick={() => run()}>{busy ? "Reading CKB testnet…" : "Verify"}</button>
      </div>
      {err && <p className="badge bad">{err}</p>}
      {res && (
        <div className="card">
          <p className="big">{res.receipt_valid ? <span className="badge ok">Valid receipt</span> : <span className="badge bad">Not valid</span>}</p>
          {!res.receipt_valid && <p className="muted">{res.reason}</p>}
          <div className="row"><span>Agreement on CKB</span><span><a className="mono" href={res.explorer} target="_blank" rel="noreferrer">{res.agreement_tx.slice(0, 14)}…</a> block {res.agreement_block ? Number(res.agreement_block).toLocaleString() : "?"}</span></div>
          <div className="row"><span>Lender signature</span><span>{res.lender_sig_valid ? "valid" : "INVALID"}</span></div>
          <div className="row"><span>Buyer acceptance</span><span>{res.buyer_accepted ? "signed by buyer" : "not recorded"}</span></div>
          <div className="row"><span>Asset</span><span>{res.asset_type}</span></div>
          <div className="row"><span>Instalments proven</span><span>{res.units_proven} of {res.n}</span></div>
          <div className="row"><span>Paid (deposit + proven)</span><span>{money(res.total_paid_proven, res.currency)}</span></div>
          <div className="row"><span>Hire-purchase price</span><span>{money(res.hp_price, res.currency)}</span></div>
          <div className="row"><span>Remaining</span><span>{money(res.remaining, res.currency)}</span></div>
          <div className="row"><span>Protected threshold ({res.threshold})</span><span>{res.protected_by_receipt ? <span className="badge ok">Protected</span> : "not reached"}</span></div>
          {res.anchors.map((an) => (
            <div className="row" key={an.tx}><span>Anchor j={an.j ?? "?"}</span><span>{an.commitment_matches ? "matches" : "does not match"} · <a className="mono" href={EXPLORER_TX + an.tx} target="_blank" rel="noreferrer">{an.tx.slice(0, 10)}…</a></span></div>
          ))}
          {res.protected_record && <div className="row"><span>Protected record j={res.protected_record.j}</span><span>{res.protected_record.link_valid ? "valid" : "invalid"} · <a className="mono" href={EXPLORER_TX + res.protected_record.tx} target="_blank" rel="noreferrer">{res.protected_record.tx.slice(0, 10)}…</a></span></div>}
          <p className="muted">x0 (on-chain): <span className="mono">{res.x0}</span></p>
        </div>
      )}
    </main>
  );
}
