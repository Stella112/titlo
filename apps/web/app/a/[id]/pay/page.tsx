"use client";
import { use, useEffect, useRef, useState } from "react";
import { TitleCard } from "@/components/TitleCard";
import { api, buyerToken, ckb, money, CKB, EXPLORER_TX, type Agreement, type Receipt } from "@/lib/api";
import { createKeys, hasStoredKeys, storedMethod, unlockKeys, type NodeKeys } from "@/lib/keystore";
import { hex, isReady, startBrowserNode, type FiberNode } from "@/lib/fiber";
import { applyDayPass, bikeMode, initBike, loadBike, submitLink, type BikeState } from "@/lib/bike";

const CHANNEL_FUNDING = 500n * CKB; // from the 600 testnet CKB starter funds; rest covers fees
const MAX_FEE = CKB / 10n;
type Phase = "keys" | "starting" | "channel" | "ready";
interface PaidReceipt { j: number; link: string; paymentHash: string; units: number; amount: string; at: string; bike: string }

export default function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [a, setA] = useState<Agreement | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("keys");
  const [needPass, setNeedPass] = useState(false);
  const [pass, setPass] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [nodeAddr, setNodeAddr] = useState("");
  const [channel, setChannel] = useState<any>(null);
  const [paid, setPaid] = useState<PaidReceipt[]>([]);
  const [bike, setBike] = useState<BikeState | null>(null);
  const node = useRef<FiberNode | null>(null);
  const hub = useRef<{ hub_pubkey: string; hub_wss_multiaddr: string; hop_hints: unknown[] } | null>(null);
  const watchdog = useRef<ReturnType<typeof setInterval> | null>(null);
  const log = (s: string) => setLogs((l) => [...l.slice(-60), `${new Date().toISOString().slice(11, 19)} ${s}`]);

  const reload = async () => { const x = await api<Agreement>("GET", `/agreements/${id}`); setA(x); return x; };
  useEffect(() => {
    setToken(buyerToken(id));
    reload().then((x) => setBike(initBike({ id: x.id, x0: x.x0, n: x.n, lenderPubkey: x.lenderCkbPubkey }))).catch((e) => setErr(e.message));
    api("GET", "/hub").then((h) => (hub.current = h)).catch((e) => setErr(e.message));
    const saved = localStorage.getItem(`titlo:receipts:${id.toLowerCase()}`);
    if (saved) setPaid(JSON.parse(saved));
    const t = setInterval(() => setBike(loadBike(id)), 5000);
    return () => clearInterval(t);
  }, [id]);
  useEffect(() => { localStorage.setItem(`titlo:receipts:${id.toLowerCase()}`, JSON.stringify(paid)); }, [paid, id]);

  async function boot(keys: NodeKeys) {
    setPhase("starting");
    const h = hub.current!;
    const n = await startBrowserNode(keys, h.hub_wss_multiaddr, log);
    node.current = n;
    const info = await n.invokeCommand("node_info", []);
    log(`node up: ${info.pubkey.slice(0, 16)}… (fiber ${info.version})`);
    try { await n.invokeCommand("connect_peer", [{ address: h.hub_wss_multiaddr }]); } catch (e) { log(`connect_peer: ${(e as Error).message}`); }
    for (let i = 0; i < 30; i++) {
      const peers = await n.invokeCommand("list_peers", []);
      if (peers.peers?.some((p: any) => p.pubkey === h.hub_pubkey)) { log("connected to Titlo hub over WSS"); break; }
      await new Promise((r) => setTimeout(r, 1000));
    }
    // Keep the WSS peer alive: a silent peer mid-update gets force-closed (PEER_CHANNEL_RESPONSE_TIMEOUT 30 s).
    watchdog.current ??= setInterval(async () => {
      try {
        const peers = await n.invokeCommand("list_peers", []);
        if (!peers.peers?.some((p: any) => p.pubkey === h.hub_pubkey)) {
          log("hub peer lost → reconnecting");
          await n.invokeCommand("connect_peer", [{ address: h.hub_wss_multiaddr }]);
        }
      } catch { /* retry next tick */ }
    }, 5000);
    await api("POST", `/agreements/${id}/node`, { token: token!, body: { node_pubkey: info.pubkey } });
    const { ccc } = await import("@ckb-ccc/core");
    const l = info.default_funding_lock_script;
    const lock = ccc.Script.from({ codeHash: l.code_hash, hashType: l.hash_type, args: l.args });
    const addr = ccc.Address.fromScript(lock, new ccc.ClientPublicTestnet()).toString();
    setNodeAddr(addr);
    log(`node CKB address ${addr.slice(0, 20)}…`);
    await refreshChannel();
  }

  async function refreshChannel() {
    const n = node.current!, h = hub.current!;
    const r = await n.invokeCommand("list_channels", [{ pubkey: h.hub_pubkey }]);
    const ch = (r.channels ?? []).find(isReady) ?? (r.channels ?? [])[0] ?? null;
    setChannel(ch);
    setPhase(ch && isReady(ch) ? "ready" : "channel");
    return ch;
  }

  async function unlock() {
    setErr(""); setBusy("Unlocking node key…");
    try {
      let keys: NodeKeys;
      if (!hasStoredKeys()) {
        const r = await createKeys(needPass ? pass : undefined);
        if (r === "passphrase-needed") { setNeedPass(true); log("WebAuthn PRF unavailable on this device → passphrase fallback"); setBusy(""); return; }
        log(`node key created, encrypted with ${r.method === "prf" ? "passkey (WebAuthn PRF)" : "passphrase"}`);
        keys = r.keys;
      } else {
        keys = await unlockKeys(storedMethod() === "passphrase" ? pass : undefined);
        log("node key unlocked");
      }
      await boot(keys);
    } catch (e) { setErr((e as Error).message); setPhase("keys"); }
    setBusy("");
  }

  async function openChannel() {
    setErr("");
    try {
      const n = node.current!, h = hub.current!;
      setBusy("Requesting testnet starter CKB…");
      const f = await api<{ txHash: string; already: boolean }>("POST", `/agreements/${id}/node-funding`, { token: token!, body: { address: nodeAddr } });
      log(`starter funds ${f.already ? "already sent" : "sent"}: ${f.txHash.slice(0, 18)}…`);
      setBusy("Opening channel to hub (funding tx confirms on CKB, ~1–2 min)…");
      let o: any = null;
      for (let i = 0; i < 10 && !o; i++) {
        try { o = await n.invokeCommand("open_channel", [{ pubkey: h.hub_pubkey, funding_amount: hex(CHANNEL_FUNDING) }]); }
        catch (e) {
          const m = (e as Error).message;
          if (!/Init message|not connected|feature not found/i.test(m) || i === 9) throw e;
          log("hub handshake pending → reconnect and retry");
          try { await n.invokeCommand("connect_peer", [{ address: h.hub_wss_multiaddr }]); } catch { /* already connecting */ }
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      log(`open_channel → temporary id ${String(o.temporary_channel_id).slice(0, 18)}…`);
      for (let i = 0; i < 120; i++) {
        const ch = await refreshChannel();
        if (ch && isReady(ch)) { log("channel ready"); break; }
        if (i % 10 === 0 && ch) log(`channel state: ${ch.state?.state_name ?? ch.state}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function pay(days: number) {
    setErr("");
    const n = node.current!;
    try {
      const st = (await reload()).status;
      const units = Math.max(days, st.min_units_next_invoice ?? 1);
      setBusy(`Requesting invoice for ${units} day(s)…`);
      // A cancelled/expired invoice burns its hash forever; if this day count hits a burnt hash, step up
      // to the next payable count (the extra link is priced in, CLAUDE.md §6.1) and show the real amount.
      let inv: { invoice: string; payment_hash: string; amount: string; link_index: number; units: number } | null = null;
      for (let u = units; u < units + 5 && !inv; u++) {
        try { inv = await api("POST", `/agreements/${id}/invoices`, { token: token!, body: { units: u } }); }
        catch (e) { if ((e as { code?: string }).code !== "invoice_exists") throw e; log(`${u} day(s) not payable (burnt hash) → trying ${u + 1}`); }
      }
      if (!inv) throw new Error("no payable invoice found");
      setBusy(`Paying ${inv.units} day(s), ${money(inv.amount, a?.currency)} over Fiber… keep this screen open`);
      const h = await api<{ hop_hints: unknown[] }>("GET", "/hub");
      const s = await n.invokeCommand("send_payment", [{ invoice: inv.invoice, max_fee_amount: hex(MAX_FEE), ...(h.hop_hints?.length ? { hop_hints: h.hop_hints } : {}) }]);
      let p = s;
      for (let i = 0; i < 90 && p.status !== "Success" && p.status !== "Failed"; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        p = await n.invokeCommand("get_payment", [{ payment_hash: s.payment_hash }]);
      }
      if (p.status !== "Success") throw new Error(`payment ${p.status}${p.failed_error ? ": " + p.failed_error : ""}`);
      let link: string | undefined = p.payment_preimage;
      log(`payment Success ${String(s.payment_hash).slice(0, 18)}… preimage ${link ? "received from own node" : "missing in get_payment"}`);
      if (!link) {
        // fallback: lender-published receipt (logged; the buyer's own node should return the preimage)
        for (let i = 0; i < 10 && !link; i++) {
          const r = await api<{ receipts: Receipt[] }>("GET", `/agreements/${id}/receipts`);
          link = r.receipts.find((x) => x.paymentHash === s.payment_hash)?.link;
          if (!link) await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (!link) throw new Error("no receipt preimage");
      const v = await submitLink(id, link, inv.link_index);
      log(v.ok ? `bike controller verified link j=${inv.link_index} (${v.hashes} hashes) → unlocked` : `bike controller rejected: ${v.reason}`);
      setBike(loadBike(id));
      setPaid((x) => [{ j: inv!.link_index, link: link!, paymentHash: s.payment_hash, units: inv!.units, amount: inv.amount, at: new Date().toISOString(), bike: v.ok ? "unlocked" : v.reason }, ...x]);
      await reload();
      await refreshChannel();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function grace() {
    setErr(""); setBusy("Requesting a grace day…");
    try {
      const g = await api<{ pass: import("@titlo/ckb").SignedDayPass; grace_days_used: number; grace_days_max: number }>("POST", `/agreements/${id}/grace`, { token: token!, body: { days: 1, reason: "buyer requested grace day" } });
      const v = await applyDayPass(id, g.pass);
      log(v.ok ? `grace day pass verified by bike controller (${g.grace_days_used}/${g.grace_days_max} used)` : `bike rejected day pass: ${v.reason}`);
      setBike(loadBike(id));
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  const shareUrl = (r: PaidReceipt) => a?.onchain.agreementTx ? `/verify?a=${a.onchain.agreementTx}&j=${r.j}&x=${r.link}` : null;

  if (!a) return <main><p className="muted">{err || "Loading…"}</p></main>;
  const st = a.status;
  const pct = Math.min(100, Number((BigInt(st.total_paid) * 1000n) / BigInt(a.hpPrice)) / 10);
  const mode = bike ? bikeMode(bike) : "locked";
  return (
    <main>
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">Fiber testnet (Fibt) · testnet CKB</span></div>
      <h1>{a.assetDescription}</h1>
      <div className="card">
        <div className="bar"><i style={{ width: `${pct}%` }} /><b style={{ left: `${(a.threshold.num / a.threshold.den) * 100}%` }} /></div>
        <p className="muted">{money(st.total_paid, a.currency)} of {money(a.hpPrice, a.currency)} · {st.units_paid}/{a.n} days paid {st.protected && <span className="badge ok">Protected</span>}</p>
      </div>

      <div className="card">
        <div className="badges"><span className="badge sim">Simulated</span> bike controller</div>
        <div className="bike">🏍️</div>
        <p className="big" style={{ textAlign: "center" }}>
          {mode === "unlocked-forever" ? "Unlocked permanently" : mode === "unlocked" ? "Unlocked" : mode === "day-pass" ? "Unlocked (day pass)" : mode === "grace" ? "Grace period" : "Locked"}
        </p>
        {bike && bike.paidUntil > 0 && <p className="muted" style={{ textAlign: "center" }}>Paid until {new Date(bike.paidUntil).toLocaleString()} · last verified link j={bike.jLast}</p>}
      </div>

      {token && !st.completed && <button className="secondary" disabled={!!busy} onClick={grace}>Request a grace day (lender-signed day pass)</button>}
      {!token && <p className="badge bad">Open your lender&apos;s link first (buyer key missing).</p>}

      {phase === "keys" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Your payment node</h2>
          <p className="muted">A Fiber node runs inside this page. Its key is encrypted with your passkey{needPass || storedMethod() === "passphrase" ? " — this device needs a passphrase instead" : ""}.</p>
          {(needPass || storedMethod() === "passphrase") && <input type="password" placeholder="Passphrase (min 8 chars)" value={pass} onChange={(e) => setPass(e.target.value)} />}
          <button disabled={!!busy || !token || ((needPass || storedMethod() === "passphrase") && pass.length < 8)} onClick={unlock}>{busy || (hasStoredKeys() ? "Unlock my node" : "Create my node")}</button>
        </div>
      )}
      {phase === "starting" && <div className="card"><p>{busy || "Starting node…"}</p></div>}
      {phase === "channel" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Open a payment channel</h2>
          <p className="muted">Demo funding: the lender sends your node testnet CKB, and your node opens a {ckb(CHANNEL_FUNDING)} channel to the Titlo hub.</p>
          {channel && <p className="muted">Channel state: {channel.state?.state_name ?? String(channel.state)}</p>}
          <button disabled={!!busy || !nodeAddr} onClick={openChannel}>{busy || "Open channel"}</button>
        </div>
      )}
      {phase === "ready" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Pay</h2>
          <p className="muted">Channel balance {ckb(BigInt(channel.local_balance))} · next payment covers at least {st.min_units_next_invoice ?? 1} day(s)</p>
          {a.currency === "tNGN" && <p className="muted"><span className="badge">Testnet</span> This agreement is priced in tNGN (testnet). Your browser node's channel holds testnet CKB, so tNGN instalments are not payable from this screen in this build; they are paid from the Titlo test buyer node.</p>}
          <div className="grid3">
            <button disabled={!!busy || st.completed || a.currency === "tNGN"} onClick={() => pay(1)}>Today<br /><small>{money(BigInt(a.unitPrice), a.currency)}</small></button>
            <button disabled={!!busy || st.completed || a.currency === "tNGN"} onClick={() => pay(3)}>3 days<br /><small>{money(3n * BigInt(a.unitPrice), a.currency)}</small></button>
            <button disabled={!!busy || st.completed || a.currency === "tNGN"} onClick={() => pay(7)}>1 week<br /><small>{money(7n * BigInt(a.unitPrice), a.currency)}</small></button>
          </div>
          {busy && <p className="muted">{busy}</p>}
        </div>
      )}
      {err && <p className="badge bad">{err}</p>}

      <TitleCard id={id} />

      {paid.length > 0 && (
        <>
          <h2>Receipts</h2>
          {paid.map((r) => (
            <div className="card" key={r.paymentHash}>
              <div className="row"><span>Days</span><span>{r.units} · link j={r.j}</span></div>
              <div className="row"><span>Amount</span><span>{money(r.amount, a.currency)}</span></div>
              <div className="row"><span>When</span><span>{new Date(r.at).toLocaleString()}</span></div>
              <p className="muted">Receipt (payment preimage, yours to keep):</p>
              <p className="mono">{r.link}</p>
              <p className="muted">Simulator: {r.bike}</p>
              {shareUrl(r) && <a className="btn secondary" href={shareUrl(r)!} target="_blank" rel="noreferrer">Verify / share this receipt</a>}
            </div>
          ))}
        </>
      )}
      {a.onchain.agreementTx && <p className="muted">Agreement on CKB: <a className="mono" href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer">{a.onchain.agreementTx.slice(0, 18)}…</a></p>}
      <details><summary className="muted">Node log</summary><div className="log">{logs.join("\n")}</div></details>
    </main>
  );
}
