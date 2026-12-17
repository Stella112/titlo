/** Phase 2b check: titlo_get_statement over MCP without a token (refused) and with the lender key (signed statement). */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const URL_ = new URL(process.env.MCP_URL ?? "http://127.0.0.1:8850/mcp");
const id = process.argv[2]!;
async function call(token?: string) {
  const c = new Client({ name: "titlo-check", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(URL_, token ? { requestInit: { headers: { authorization: `Bearer ${token}` } } } : {}));
  const r: any = await c.callTool({ name: "titlo_get_statement", arguments: { agreement_id: id } });
  await c.close();
  return r;
}
const pub = await call();
console.log("no token:", pub.isError ? "refused" : "ALLOWED", String(pub.content?.[0]?.text ?? "").slice(0, 90));
const len = await call(process.env.API_BEARER_LENDER_AGENT);
const sc = len.structuredContent ?? JSON.parse(len.content[0].text);
console.log("agent lender key:", len.isError ? "refused" : "ok", "s9.paid_or_tendered", sc.s9?.paid_or_tendered, "s9_2", sc.s9_2?.recoverable, "signed", !!sc.lender_sig);
process.exit(0);
