"use client";
import { useEffect, useState } from "react";
import { EXPLORER_TX } from "@/lib/api";
import { lenderState, type LenderState } from "@/lib/lender";

export function LenderBadge({ lenderKey }: { lenderKey: string }) {
  const [s, setS] = useState<LenderState | null>(null);
  useEffect(() => { let on = true; lenderState(lenderKey).then((r) => on && setS(r)); return () => { on = false; }; }, [lenderKey]);
  if (!s) return <p className="muted" role="status">Checking the lender on CKB…</p>;
  if (s.state === "unknown") return <p className="badge testnet" role="status">Could not check the lender right now. Try again in a minute.</p>;
  if (s.state === "not") return <p className="badge bad" role="alert">Not an approved lender: {s.reason}. Do not pay.</p>;
  return <p role="status"><span className="badge ok">Approved lender</span> {s.approval.name} <a className="mono" href={EXPLORER_TX + s.approval.tx} target="_blank" rel="noreferrer">see the entry on CKB</a><br /><small className="muted">Titlo&apos;s own testnet register. It is not a government licence.</small></p>;
}
