"use client";
import { useEffect, useState } from "react";
import { CircleHelp, House, ReceiptText, Wallet } from "lucide-react";

/** Buyer navigation: a bar at the bottom on phones, a row of tabs on wider screens. Plain links, full page loads. */
export function BuyerNav({ id }: { id?: string }) {
  const [at, setAt] = useState("");
  useEffect(() => { const f = () => setAt(location.pathname + (location.hash === "#receipts" ? "#receipts" : "")); f(); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const items: [string, string, typeof House][] = [["/account", "Home", House], ...(id ? [[`/a/${id}/pay`, "Pay", Wallet]] as [string, string, typeof House][] : []), ["/account#receipts", "Receipts", ReceiptText], ...(id ? [[`/a/${id}/help`, "Help", CircleHelp]] as [string, string, typeof House][] : [])];
  return <nav className="dock" aria-label="My agreement">{items.map(([h, n, I]) => <a key={h} href={h} aria-current={at === h ? "page" : undefined}><I size={20} strokeWidth={1.75} aria-hidden="true" />{n}</a>)}</nav>;
}
