// Door to the watchtower node for phones. A browser Fiber node (fiber-js 0.10.1) can only use a plain WebSocket
// address, with no token. This gate checks the address, then calls the watchtower with a short-lived Biscuit token
// that allows watchtower methods only, for that phone's own id. Binds to 127.0.0.1; Caddy adds TLS.
//   wss://<host>/watch/<id>/<hmac>    id = 32 random-looking bytes from the phone's own key, hmac from the Titlo API
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { base58, token } from "./lib.mjs";

const { WATCH_BISCUIT_KEY, WATCH_SECRET, WATCH_RPC = "http://127.0.0.1:8257", WATCH_PORT = "8860" } = process.env;
if (!WATCH_BISCUIT_KEY || !WATCH_SECRET) throw new Error("WATCH_BISCUIT_KEY and WATCH_SECRET are required");
const METHODS = new Set(["create_watch_channel", "remove_watch_channel", "update_revocation", "update_pending_remote_settlement", "update_local_settlement", "create_preimage", "remove_preimage"]);
const MAX_OPEN = 200, MAX_PER_ID = 4, PER_MINUTE = 240, open = new Map();
let total = 0;
const stats = { accepted: 0, calls: {}, refused: 0, failed: 0 };

function idOf(url) {
  const m = /^\/watch\/([0-9a-f]{64})\/([0-9a-f]{64})$/.exec(url ?? "");
  if (!m) return null;
  const want = createHmac("sha256", WATCH_SECRET).update(`titlo-watch-v1:${m[1]}`).digest();
  return timingSafeEqual(want, Buffer.from(m[2], "hex")) ? m[1] : null;
}
const server = createServer((q, r) => { r.writeHead(q.url === "/health" ? 200 : 404, { "content-type": "application/json" }); r.end(q.url === "/health" ? JSON.stringify({ open: total, ...stats }) : "{}"); });
const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on("upgrade", (req, socket, head) => {
  const id = idOf(req.url), n = open.get(id) ?? 0;
  if (!id || total >= MAX_OPEN || n >= MAX_PER_ID) { stats.refused++; socket.end(`HTTP/1.1 ${id ? 429 : 403} No\r\nConnection: close\r\n\r\n`); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    open.set(id, n + 1); total++; stats.accepted++;
    const rights = `write("watchtower"); node("${base58(Buffer.from(id, "hex"))}");`;
    let t = null, until = 0, count = 0, minute = 0, alive = true;
    const beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 30_000);
    ws.on("pong", () => { alive = true; });
    // One at a time and in order: the watchtower needs revocations in sequence.
    let queue = Promise.resolve();
    ws.on("message", (raw) => { queue = queue.then(() => handle(raw)); });
    async function handle(raw) {
      let m; try { m = JSON.parse(raw); } catch { return; }
      const reply = (x) => ws.readyState === 1 && ws.send(JSON.stringify({ jsonrpc: "2.0", id: m?.id ?? null, ...x }));
      const now = Math.floor(Date.now() / 60_000); if (now !== minute) { minute = now; count = 0; }
      if (Array.isArray(m) || !METHODS.has(m?.method) || ++count > PER_MINUTE) { stats.refused++; return reply({ error: { code: -32601, message: "not allowed here" } }); }
      if (Date.now() > until) { t = token(WATCH_BISCUIT_KEY, rights, 3600); until = Date.now() + 3_000_000; }
      try {
        const r = await fetch(WATCH_RPC, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m.method, params: m.params ?? [] }), signal: AbortSignal.timeout(15_000) });
        const j = await r.json();
        if (j.error) { stats.failed++; console.error(m.method, j.error.code, String(j.error.message).slice(0, 120)); return reply({ error: { code: j.error.code, message: j.error.message } }); }
        stats.calls[m.method] = (stats.calls[m.method] ?? 0) + 1;
        console.log(`${id.slice(0, 8)} ${m.method} ok`); // never the contents
        reply({ result: j.result ?? null });
      } catch { stats.failed++; reply({ error: { code: -32000, message: "watchtower is not answering" } }); }
    }
    ws.on("error", () => undefined);
    ws.on("close", () => { clearInterval(beat); total--; const k = open.get(id) - 1; if (k) open.set(id, k); else open.delete(id); });
  });
});
server.listen(Number(WATCH_PORT), "127.0.0.1", () => console.log(`watchgate on 127.0.0.1:${WATCH_PORT}`));
