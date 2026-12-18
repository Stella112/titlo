// Prints a node's testnet funding lock (args only are node-specific). Usage: node node-address.mjs <port> ; needs OP_KEY (root key)
import { token } from "./lib.mjs";
const r = await (await fetch(`http://127.0.0.1:${process.argv[2]}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token(process.env.OP_KEY, 'read("node");', 120)}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "node_info", params: [] }) })).json();
if (r.error) throw new Error(r.error.message);
console.log(JSON.stringify(r.result.default_funding_lock_script));
