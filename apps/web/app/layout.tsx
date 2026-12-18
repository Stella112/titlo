import "./globals.css";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
export const metadata = { title: "Titlo: every instalment is proof of ownership (testnet)", description: "Instalment payments over Fiber Network, with receipts that check against CKB. Testnet demo.", icons: { icon: "/icon.svg" } };
export const viewport = { width: "device-width", initialScale: 1, themeColor: "#f6f5f1" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en"><body>
      <a className="skip" href="#content">Skip to content</a>
      <Header />
      <div id="content">{children}</div>
      <footer>
        <nav aria-label="More"><a href="/investor">Investors</a><a href="/union">Unions</a><a href="/agent">Payment agent</a><a href="/docs">Developers</a><a href="/restore">Restore a backup</a></nav>
        <p>CKB testnet and Fiber testnet only. No real money. Titlo gives guidance, not legal advice.</p>
      </footer>
    </body></html>
  );
}
