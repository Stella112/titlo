import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
export const metadata = { title: "Titlo: API and AI assistant guide" };
export const dynamic = "force-static";

/** Copied from docs/ into public/docs before each build (package.json, prebuild). */
const read = (f: string) => { const p = join(process.cwd(), "public", "docs", f); return existsSync(p) ? readFileSync(p, "utf8") : ""; };
const GUIDES: [string, string][] = [["quickstart.md", "Quick start"], ["mcp.md", "AI assistants (MCP)"], ["api.md", "REST API"], ["webhooks.md", "Webhooks"], ["status.md", "What is tested, simulated and planned"]];

export default function DocsPage() {
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span></div>
      <h1>API and AI assistant guide</h1>
      <p>Titlo answers AI assistants over MCP at <span className="mono">/mcp</span> and other systems over REST at <span className="mono">/api/v1</span>. No tool can move a buyer&apos;s money.</p>
      <a className="btn secondary" href="/docs/openapi.yaml">Download openapi.yaml</a>
      {GUIDES.map(([f, t]) => { const text = read(f); return text && <details className="card" key={f}><summary><b>{t}</b></summary><pre className="pre mono">{text}</pre></details>; })}
    </main>
  );
}
