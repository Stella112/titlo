// Browser Fiber node (fiber-js 0.10.1, WASM) connected to the Titlo hub over WSS.
export const FIBER_JS_URL = "/fiber/fiber-js-0.10.1.js";
export const CKB_RPC = "https://testnet.ckbapp.dev/";

type FiberMod = { Fiber: new () => FiberNode };
export interface FiberNode {
  start(config: string, fiberKey: Uint8Array, ckbKey?: Uint8Array, chainSpec?: string, logLevel?: string, dbPrefix?: string): Promise<void>;
  getDefaultConfig(network: "testnet", ckbRpcUrl: string): string;
  invokeCommand(name: string, args?: unknown[]): Promise<any>;
  stop(): Promise<void>;
}

/** Warm the HTTP cache for the 16.6 MB bundle (called from the contract page while the buyer reads). */
export function prefetchFiber() {
  // Keeps the node file on the phone after the first download.
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  fetch(FIBER_JS_URL, { cache: "force-cache" }).catch(() => undefined);
}

let mod: Promise<FiberMod> | null = null;
function loadFiber(): Promise<FiberMod> {
  // Dynamic import of a static same-origin file, kept out of the bundler on purpose.
  mod ??= (new Function("u", "return import(u)") as (u: string) => Promise<FiberMod>)(FIBER_JS_URL);
  return mod;
}

export interface UdtScript { code_hash: string; hash_type: string; args: string }

export async function startBrowserNode(keys: { fiber: Uint8Array; ckb: Uint8Array }, hubWss: string, log: (s: string) => void, tngn?: UdtScript | null, watchUrl?: string | null): Promise<FiberNode> {
  if (!crossOriginIsolated) throw new Error("page is not cross-origin isolated (SharedArrayBuffer unavailable)");
  log("loading fiber-js 0.10.1 (WASM)…");
  const { Fiber } = await loadFiber();
  const YAML = await import("yaml");
  const fiber = new Fiber();
  const doc = YAML.parseDocument(fiber.getDefaultConfig("testnet", CKB_RPC), { schema: "failsafe" });
  // Browser nodes cannot dial TCP bootnodes; use the Titlo hub over WSS (fiber-js README).
  doc.setIn(["fiber", "listening_addr"], "/ip4/127.0.0.1/tcp/8228");
  doc.setIn(["fiber", "bootnode_addrs"], [hubWss]);
  doc.setIn(["fiber", "announce_listening_addr"], "false"); // the failsafe schema holds text only; it is written as plain false
  // tNGN (testnet xUDT) must be whitelisted on every node of a token channel (Phase 9; fnn ckb.udt_whitelist).
  if (tngn) {
    const cellDep = { type_id: { code_hash: "0x00000000000000000000000000000000000000000000000000545950455f4944", hash_type: "type", args: "0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae" } };
    const entry = { name: "tNGN", script: { code_hash: tngn.code_hash, hash_type: tngn.hash_type, args: tngn.args }, cell_deps: [cellDep], auto_accept_amount: "100000" };
    if (doc.hasIn(["ckb", "udt_whitelist"])) doc.addIn(["ckb", "udt_whitelist"], entry);
    else doc.setIn(["ckb", "udt_whitelist"], [entry]);
  }
  // A second watcher on our server for times this phone is off. The phone keeps its own watcher on too.
  if (watchUrl) { doc.setIn(["fiber", "standalone_watchtower_rpc_url"], watchUrl); log("watchtower connected: it watches channels opened from now on"); }
  else log("no outside watchtower right now; this phone watches its own channel while open");
  log("starting browser node…");
  await fiber.start(doc.toString({ lineWidth: 0 }), keys.fiber, keys.ckb, undefined, "info", "/titlo-buyer");
  return fiber;
}

/**
 * Address of this phone's own place on the watchtower, or null. The id comes from the phone's key, so nobody else can
 * name it. It is tried first, because the Fiber node refuses to start when a watchtower address does not answer.
 */
export async function watchAddress(keys: { fiber: Uint8Array }, ask: (id: string) => Promise<string>): Promise<string | null> {
  try {
    const tag = new TextEncoder().encode("titlo-watch-id-v1"), b = new Uint8Array(tag.length + keys.fiber.length);
    b.set(tag); b.set(keys.fiber, tag.length);
    const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const url = await ask(id);
    const ok = await new Promise<boolean>((res) => { const w = new WebSocket(url), t = setTimeout(() => { res(false); w.close(); }, 5000); // An open socket is not enough: the hub's payment port accepts sockets too. Only the watchtower gate answers JSON-RPC.
      w.onopen = () => w.send('{"jsonrpc":"2.0","id":1,"method":"hello","params":[]}');
      w.onmessage = (m) => { clearTimeout(t); res(typeof m.data === "string" && m.data.includes('"jsonrpc"')); w.close(); }; w.onerror = () => { clearTimeout(t); res(false); }; });
    return ok ? url : null;
  } catch { return null; }
}

export const hex = (n: bigint) => "0x" + n.toString(16);
export const isReady = (c: any) => /^channel_?ready$/i.test(typeof c?.state === "string" ? c.state : c?.state?.state_name ?? "");
