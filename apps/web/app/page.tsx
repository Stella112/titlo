import { TryDemo } from "@/components/TryDemo";

export default function Home() {
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>Titlo</h1>
      <p>Every instalment payment is a receipt and a step toward ownership. Payments run over Fiber Network; each settled payment is credited as a link in a SHA-256 hash chain whose root is committed on CKB.</p>
      <TryDemo />
      <div className="card">
        <p className="muted">Buyers open their agreement from the link the lender shares (for example on WhatsApp): <span className="mono">/a/&lt;agreement-id&gt;</span>.</p>
        <p className="muted">CKB testnet + Fiber testnet only. No real money.</p>
        <a className="btn" href="/check">Check a contract with AI</a>
        <a className="btn secondary" href="/verify">Verify a receipt</a>
        <a className="btn secondary" href="/lender">Lender dashboard</a>
        <a className="btn secondary" href="/investor">Check an investor export</a>
        <a className="btn secondary" href="/union">Union and scheme totals</a>
        <a className="btn secondary" href="/agent">Payment agent (simulated)</a>
        <p className="muted"><a href="/docs">API and AI assistant guide</a> · <a href="/restore">Restore a backup on this phone</a></p>
      </div>
    </main>
  );
}
