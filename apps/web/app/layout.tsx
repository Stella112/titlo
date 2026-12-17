import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "Titlo — every instalment is proof of ownership (testnet)", description: "Instalment payments over Fiber Network with receipts committed on CKB. Testnet demo." };
export const viewport = { width: "device-width", initialScale: 1 };
export default function RootLayout({ children }: { children: ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
