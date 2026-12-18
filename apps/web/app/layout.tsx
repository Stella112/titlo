import "./globals.css";
import { Geist_Mono, Inter, Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
// Downloaded at build time and served from our own address, so the isolated payment page can use them too.
const sans = Inter({ subsets: ["latin", "latin-ext"], variable: "--sans" });
const head = Manrope({ subsets: ["latin", "latin-ext"], variable: "--head" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--mono" });
const LINKS: [string, [string, string][]][] = [
  ["Buyers", [["/#demo", "Try the demo"], ["/account", "My assets"], ["/verify", "Verify a receipt"], ["/restore", "Restore a backup"]]],
  ["Contracts", [["/check", "Check a contract"], ["/union", "Unions"]]],
  ["Lenders", [["/lender", "Dashboard"], ["/investor", "Investors"], ["/agent", "Payment agent"]]],
  ["Developers", [["/docs", "API and tools"], ["/#demo", "Open a test agreement"]]],
];
export const metadata = { title: "Titlo: Pay. Prove. Own. (testnet)", description: "Instalment payments over Fiber Network, with receipts that check against CKB. Testnet demo.", icons: { icon: "/icon.svg" } };
export const viewport = { width: "device-width", initialScale: 1, themeColor: "#f6f7f4" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${head.variable} ${mono.variable}`}><body>
      <a className="skip" href="#content">Skip to content</a>
      <Header />
      <div id="content">{children}</div>
      <footer>
        <nav aria-label="More">{LINKS.map(([h, l]) => <div key={h}><p>{h}</p>{l.map(([u, n]) => <a key={u} href={u}>{n}</a>)}</div>)}</nav>
        <p>CKB testnet and Fiber testnet only. No real money. Titlo gives guidance, not legal advice.</p>
      </footer>
    </body></html>
  );
}
