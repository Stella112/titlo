import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "./server";

const HOST = process.env.MCP_HOST ?? "127.0.0.1";
const PORT = Number(process.env.MCP_PORT ?? 8850);

// Stateless streamable HTTP: a fresh server + transport per request (SDK guidance for stateless mode).
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/mcp/healthz") { res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true,"network":"testnet"}'); return; }
  if (url.pathname !== "/mcp") { res.writeHead(404).end(); return; }
  if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed (stateless server: POST only)" }, id: null })); return; }
  const h = req.headers.authorization ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  const authed = req as typeof req & { auth?: { token: string; clientId: string; scopes: string[] } };
  if (token) authed.auth = { token, clientId: "titlo-mcp-client", scopes: [] };
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { void transport.close(); void server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(authed, res);
  } catch (e) {
    console.error("mcp error", (e as Error).message);
    if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }));
  }
}).listen(PORT, HOST, () => console.log(`titlo MCP (testnet) on http://${HOST}:${PORT}/mcp`));
