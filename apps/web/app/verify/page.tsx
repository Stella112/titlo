"use client";
import { useEffect, useState } from "react";
import { BadgeCheck, CircleCheck, CircleDashed, CircleX, ShieldX } from "lucide-react";
import { Amount, AssetIcon, KIND, percent } from "@/components/Ui";
import { LenderBadge } from "@/components/LenderBadge";
import { Scan } from "@/components/Qr";
import { EXPLORER_TX } from "@/lib/api";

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

  /** A receipt link is checked here; an agreement ID or a code from the asset opens its public status page. */
  async function open(text: string) {
    setErr("");
    const id = /[?&]x=/.test(text) ? null : text.match(/0x[0-9a-f]{64}/i)?.[0];
    if (id) { location.assign(`/p/${id.toLowerCase()}`); return; }
    const r = await load(text);
    if (r) run(r.a, r.x, r.j, r.an ?? [], r.p ?? "");
  }

  const Line = ({ ok, title, children }: { ok: boolean | null; title: string; children?: React.ReactNode }) => <li>{ok === null ? <CircleDashed size={20} className="wait" aria-label="Not recorded" /> : ok ? <CircleCheck size={20} className="yes" aria-label="Passed" /> : <CircleX size={20} className="no" aria-label="Failed" />}<div><p>{title}</p>{children && <small>{children}</small>}</div></li>;
  const good = !!res?.receipt_valid && res.lender_sig_valid;
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Verify a receipt</h1>
      <p className="sub">Check that an instalment was really recorded. This runs in your browser against a public CKB node, so you don&apos;t have to trust Titlo or the lender.</p>
      <div className="card">
        <form onSubmit={(e) => { e.preventDefault(); open(paste); }}>
          <label htmlFor="paste">Receipt link or agreement ID</label>
          <input id="paste" placeholder="Paste it here" autoComplete="off" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button disabled={!paste || busy}>{busy ? "Reading CKB testnet…" : "Check"}</button>
        </form>
        <Scan onCode={open} label="Scan a receipt, or the code on the bike or kit" />
        <details><summary className="muted">Enter the details by hand</summary>
          <label>Agreement transaction hash<input placeholder="0x…" value={agTx} onChange={(e) => setAgTx(e.target.value)} /></label>
          <label>Receipt (payment preimage)<input placeholder="0x…" value={link} onChange={(e) => setLink(e.target.value)} /></label>
          <label>Instalment number<input inputMode="numeric" value={j} onChange={(e) => setJ(e.target.value)} /></label>
          <button className="secondary" disabled={busy || !agTx || !link || j === ""} onClick={() => run()}>{busy ? "Reading CKB testnet…" : "Verify these details"}</button>
        </details>
      </div>
      {busy && <p className="muted" role="status">Reading the agreement from CKB testnet…</p>}
      {err && <p className="note bad" role="alert">{err}</p>}
      {res && <>
        <div className={`verdict ${good ? "good" : ""}`} role="status">{good ? <BadgeCheck size={40} strokeWidth={1.5} aria-hidden="true" /> : <ShieldX size={40} strokeWidth={1.5} aria-hidden="true" />}<div><h2>{good ? "Valid receipt" : "Not valid"}</h2><p>{good ? `Proves ${res.units_proven} of ${res.n} instalments.` : res.receipt_valid ? "The lender's signature on this agreement did not pass." : "This receipt does not match the agreement on CKB. Do not rely on it."}</p></div></div>
        <div className="card">
          <h2>What was checked</h2>
          <ul className="list steps">
            <Line ok={true} title="Agreement found on CKB"><a href={res.explorer} target="_blank" rel="noreferrer">See the record</a>{res.agreement_block ? `, block ${Number(res.agreement_block).toLocaleString()}` : ""}</Line>
            <Line ok={res.lender_sig_valid} title="Signed by the lender" />
            <Line ok={res.buyer_accepted ? true : null} title="Accepted by the buyer">{res.buyer_accepted ? "" : "No acceptance recorded"}</Line>
            <Line ok={res.receipt_valid} title="Receipt matches the agreement">{res.receipt_valid ? "" : res.reason}</Line>
          </ul>
          {res.lender_sig_valid && <LenderBadge lenderKey={res.lender_pubkey} />}
        </div>
        {good && <div className="card">
          <div className="head-row" style={{ justifyContent: "flex-start", alignItems: "center", gap: 12 }}><AssetIcon type={res.asset_type} /><h2 style={{ margin: 0 }}>{KIND[res.asset_type] ?? res.asset_type}</h2>{res.protected_by_receipt && <span className="badge ok">Protected</span>}</div>
          <div className="meter"><p><span>Proven by this receipt</span><b>{percent(res.total_paid_proven, res.hp_price)}%</b></p><div className="bar"><i style={{ width: `${percent(res.total_paid_proven, res.hp_price)}%` }} /></div></div>
          <div className="row"><span>Paid, deposit included</span><Amount v={res.total_paid_proven} currency={res.currency} /></div>
          <div className="row"><span>Contract total</span><Amount v={res.hp_price} currency={res.currency} /></div>
          <div className="row"><span>Remaining</span><Amount v={res.remaining} currency={res.currency} /></div>
          <div className="row"><span>Protected at {res.threshold}</span><span>{res.protected_by_receipt ? "Reached" : "Not reached"}</span></div>
          <p className="muted">A refund made after this receipt does not show here. Ask the buyer to share their history for the current balance.</p>
        </div>}
        <details className="card"><summary>Technical details</summary>
          <div className="row"><span>Agreement transaction</span><a className="mono" href={res.explorer} target="_blank" rel="noreferrer">{res.agreement_tx}</a></div>
          <div className="row"><span>First link on CKB (x0)</span><span className="mono">{res.x0}</span></div>
          <div className="row"><span>Receipt checked</span><span className="mono">{link}</span></div>
          {res.anchors.map((an) => (
            <div className="row" key={an.tx}><span>Anchor for instalment {an.j ?? "?"}</span><span>{an.commitment_matches ? "matches" : "does not match"} · <a className="mono" href={EXPLORER_TX + an.tx} target="_blank" rel="noreferrer">{an.tx.slice(0, 10)}…</a></span></div>
          ))}
          {res.protected_record && <div className="row"><span>Protected record, instalment {res.protected_record.j}</span><span>{res.protected_record.link_valid ? "valid" : res.protected_record.private && res.protected_record.statement_valid && res.protected_record.sig_valid ? "lender-signed statement valid" : "invalid"} · <a className="mono" href={EXPLORER_TX + res.protected_record.tx} target="_blank" rel="noreferrer">{res.protected_record.tx.slice(0, 10)}…</a></span></div>}
        </details>
      </>}
    </main>
  );
}
