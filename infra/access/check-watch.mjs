// Checks the watchtower and its gate without touching a channel. Usage: node check-watch.mjs [ws base]
import { createHmac, randomBytes } from "node:crypto";
import WebSocket from "ws";
const base = process.argv[2] ?? "ws://127.0.0.1:8860", rpc = process.env.WATCH_RPC ?? "http://127.0.0.1:8257";
let bad = 0; const check = (l, ok, x = "") => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", l, x); };
const id = randomBytes(32).toString("hex"), mac = (i) => createHmac("sha256", process.env.WATCH_SECRET).update(`titlo-watch-v1:${i}`).digest("hex");
const dial = (p) => new Promise((res) => { const w = new WebSocket(base + p); w.on("open", () => res(w)); w.on("error", () => res(null)); });
const ask = (w, method, params) => new Promise((res) => { w.once("message", (d) => res(JSON.parse(d))); w.send(JSON.stringify({ jsonrpc: "2.0", id: 7, method, params })); });
check("wrong address refused", (await dial(`/watch/${id}/${"0".repeat(64)}`)) === null);
const w = await dial(`/watch/${id}/${mac(id)}`); check("right address accepted", !!w);
const pre = "0x" + randomBytes(32).toString("hex"), { createHash } = await import("node:crypto"), hash = "0x" + createHash("sha256").update(Buffer.from(pre.slice(2), "hex")).digest("hex");
const a = await ask(w, "create_preimage", [{ payment_hash: hash, preimage: pre }]); check("watchtower call through the gate", !a.error && a.id === 7, JSON.stringify(a.error ?? ""));
const r = await ask(w, "remove_preimage", [{ payment_hash: hash }]); check("test entry removed again", !r.error, JSON.stringify(r.error ?? ""));
for (const m of ["node_info", "send_payment", "open_channel"]) check(`${m} refused at the gate`, !!(await ask(w, m, [])).error);
w.close();
const raw = await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "node_info", params: [] }) })).json().catch((e) => ({ error: { message: String(e) } }));
check("the node itself refuses a call without a token", !!raw.error, raw.error?.message);
console.log(bad ? "WATCHTOWER: FAIL" : "WATCHTOWER: PASS"); process.exit(bad ? 1 : 0);
