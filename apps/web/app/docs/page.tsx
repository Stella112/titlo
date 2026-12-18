import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
export const metadata = { title: "Titlo: API and AI assistant guide" };
export const dynamic = "force-static";

/** Copied from docs/ into public/docs before each build (package.json, prebuild). */
const read = (f: string) => { const p = join(process.cwd(), "public", "docs", f); return existsSync(p) ? readFileSync(p, "utf8") : ""; };
const GUIDES: [string, string][] = [["quickstart.md", "Quick start"], ["mcp.md", "AI assistants (MCP)"], ["api.md", "REST API"], ["webhooks.md", "Webhooks"], ["status.md", "What is tested, simulated and planned"]];

const NAV: [string, string][] = [["start", "Start here"], ["mcp", "AI assistants"], ["audit", "Paid audits"], ["sdk", "SDK"], ["hooks", "Webhooks"], ["keys", "Keys and access"], ["errors", "Errors"], ["guides", "Full guides"]];
const MCP = `{ "mcpServers": { "titlo": { "type": "http", "url": "https://titlo.xyz/mcp" } } }`;
const STATUS = `curl https://titlo.xyz/api/v1/agreements/0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac/status`;
const AUDIT = `# 1. Ask. The answer is HTTP 402 with a Fiber invoice.
curl -X POST https://titlo.xyz/api/v1/audit -H "content-type: application/json" \\
  -d '{"text":"<contract text>"}'

# 2. Pay the invoice, then send the same request with its payment hash.
curl -X POST https://titlo.xyz/api/v1/audit -H "content-type: application/json" \\
  -H "X-Titlo-Payment-Hash: 0x..." -d '{"text":"<contract text>"}'`;
const SDK = `const titlo = new Titlo({
  wallet: fiberWallet(new FiberClient("http://127.0.0.1:8227")),
  payees: ["<Titlo node key>"],
  maxPerAudit: 100_000_000n, // 1 testnet CKB
  maxPerDay: 500_000_000n,
});
const report = await titlo.audit(contractText);`;
const HOOK = `curl -X POST https://titlo.xyz/api/v1/webhooks -H "authorization: Bearer $LENDER" \\
  -H "content-type: application/json" \\
  -d '{"url":"https://example.org/titlo","events":["payment.received","hold.cancelled"]}'`;

export default function DocsPage() {
  return (
    <main className="wide docs">
      <div className="work">
        <nav className="side" aria-label="On this page">{NAV.map(([h, n]) => <a key={h} href={`#${h}`}>{n}</a>)}</nav>
        <div>
          <div className="badges"><span className="badge testnet">Testnet</span></div>
          <h1>Developers</h1>
          <p className="sub">REST, webhooks and assistant tools on one engine. No tool can move a buyer&apos;s money.</p>
          <section className="card" id="start"><h2>Start here</h2><p>Read a live test agreement. No key needed.</p><pre className="code">{STATUS}</pre>
            <div className="row"><span>REST</span><span className="mono">https://titlo.xyz/api/v1</span></div><div className="row"><span>Assistants (MCP)</span><span className="mono">https://titlo.xyz/mcp</span></div>
            <a className="btn secondary" href="/docs/openapi.yaml">Download openapi.yaml</a></section>
          <section className="card" id="mcp"><h2>AI assistants</h2><p>Add this to your assistant&apos;s MCP settings to get 16 tools.</p><pre className="code">{MCP}</pre><p className="muted">Public tools work at once. Buyer and lender tools need a key in the Authorization header. Buyer tools return an invoice for you to confirm; they never pay it.</p></section>
          <section className="card" id="audit"><h2>Paid audits</h2><p>Pay per contract check, in testnet CKB. The payment is held until the report is ready, and cancelled if the check fails.</p><pre className="code">{AUDIT}</pre>
            <div className="row"><span>Open</span><span>Invoice waiting for payment</span></div><div className="row"><span>Received</span><span>Held while the audit runs</span></div><div className="row"><span>Paid</span><span>Report delivered, payment taken</span></div><div className="row"><span>Cancelled</span><span>No report, held money released</span></div></section>
          <section className="card" id="sdk"><h2>SDK</h2><p>For TypeScript. It checks the invoice with your own node, caps what you spend and never pays twice for one request.</p><pre className="code">{SDK}</pre><p className="muted">Part of this project&apos;s source code; not published to npm.</p></section>
          <section className="card" id="hooks"><h2>Webhooks</h2><p>Signed notices for payments, holds, returns, disputes and title releases.</p><pre className="code">{HOOK}</pre><p className="muted">The signing secret is shown once. See subscriptions and recent deliveries in the <a href="/lender#dev">lender workspace</a>.</p></section>
          <section className="card" id="keys"><h2>Keys and access</h2><div className="row"><span>Public</span><span>Status, verification, contract check</span></div><div className="row"><span>Buyer</span><span>One agreement: invoices, requests, rights pack</span></div><div className="row"><span>Lender</span><span>Portfolio, held payments, rebates, with daily limits</span></div><p className="muted">Lender keys are set on the server. A demo gives you a key for your own agreement only.</p></section>
          <section className="card" id="errors"><h2>Errors</h2><pre className="code">{`{ "error": { "code": "hold_expired", "message": "...", "details": {} } }`}</pre><p className="muted">Common codes: invoice_exists, hold_expired, not_authorised, limit_exceeded.</p></section>
          <section id="guides"><h2>Full guides</h2>{GUIDES.map(([f, t]) => { const text = read(f); return text && <details className="card" key={f}><summary><b>{t}</b></summary><pre className="pre mono">{text}</pre></details>; })}</section>
        </div>
      </div>
    </main>
  );
}
