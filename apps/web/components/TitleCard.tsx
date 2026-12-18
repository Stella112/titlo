"use client";
import { useEffect, useState } from "react";
import { api, ckb, tngn, EXPLORER_TX } from "@/lib/api";

type Title = { spore_id: string; mint_tx: string; deposit_shannons: string; deposit_tngn_units?: string | null; held_by: "titlo-lock" | "buyer"; release_tx: string | null; lock_code_tx: string | null; lock_version?: number } | null;

/** Title Spore + deposit custody on CKB testnet (Phase 8, contracts/titlo-lock). */
export function TitleCard({ id, paid }: { id: string; paid?: boolean }) {
  const [t, setT] = useState<Title | undefined>(undefined);
  useEffect(() => {
    let stop = false;
    const load = () => api<{ title: Title }>("GET", `/agreements/${id}/onchain`).then((o) => { if (!stop) setT(o.title); }).catch(() => {});
    load();
    const iv = setInterval(load, 15000);
    return () => { stop = true; clearInterval(iv); };
  }, [id]);
  if (t === undefined) return null;
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Title &amp; deposit <span className="badge testnet">CKB testnet</span></h2>
      {!t ? <p className="muted">The title record (a Spore: digital evidence of completion, not a registered vehicle title) and the deposit are locked on CKB after you accept the agreement.</p> : (
        <>
          <p className="big">{t.held_by === "buyer" ? <span className="badge ok">Released to you</span> : <span className="badge">{paid ? "All paid: waiting for the release on CKB" : "Locked until the last instalment"}</span>}</p>
          <div className="row"><span>Title Spore</span><span className="mono">{t.spore_id.slice(0, 12)}…</span></div>
          <div className="row"><span>{t.held_by === "buyer" ? "Deposit returned" : "Deposit held"}</span><span>{t.deposit_tngn_units ? `${tngn(t.deposit_tngn_units)} (in a ${ckb(t.deposit_shannons)} cell)` : ckb(t.deposit_shannons)}</span></div>
          <div className="row"><span>Minted</span><a className="mono" href={EXPLORER_TX + t.mint_tx} target="_blank" rel="noreferrer">{t.mint_tx.slice(0, 12)}…</a></div>
          {t.release_tx && <div className="row"><span>Released</span><a className="mono" href={EXPLORER_TX + t.release_tx} target="_blank" rel="noreferrer">{t.release_tx.slice(0, 12)}…</a></div>}
          <p className="muted">CKB releases both only to your address. {t.lock_version === 3 ? "It needs your final receipt and the lender's signature. If the lender does not answer, you can release them yourself after a waiting time. The lender cannot take them back alone." : "It needs your final payment receipt."}</p>
        </>
      )}
    </div>
  );
}
