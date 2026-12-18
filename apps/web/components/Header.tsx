"use client";
import { useEffect, useState } from "react";
import { onWallet, savedAddress, shortAddress } from "@/lib/wallet";

/** Plain links on purpose: the payment page needs its own response headers, so every move is a full page load. */
export function Header() {
  const [addr, setAddr] = useState<string | null>(null);
  const [path, setPath] = useState("");
  useEffect(() => { setPath(location.pathname); const f = () => setAddr(savedAddress()); f(); return onWallet(f); }, []);
  const link = (href: string, label: string) => <a href={href} aria-current={path === href ? "page" : undefined}>{label}</a>;
  return (
    <header className="top">
      <div className="top-in">
        <a className="logo" href="/"><img src="/icon.svg" alt="" width={30} height={30} />Titlo<span className="badge testnet">Testnet</span></a>
        <nav aria-label="Main">{link("/check", "Check a contract")}{link("/verify", "Verify")}{link("/lender", "Lenders")}{link("/docs", "Developers")}</nav>
        {addr ? <a className="pill" href="/account" aria-label={`My agreements, signed in as ${addr}`}><i aria-hidden="true" />{shortAddress(addr)}</a>
          : <a className="pill solid" href="/account">Sign in</a>}
      </div>
    </header>
  );
}
