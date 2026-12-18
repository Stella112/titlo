"use client";
import { Motorbike } from "lucide-react";
import { Guide, Setup } from "@/components/Guide";
import { BuyerNav } from "@/components/BuyerNav";
import { SidePay } from "@/components/SidePay";
import { lenderState } from "@/lib/lender";
import { use, useEffect, useRef, useState } from "react";
import { Qr } from "@/components/Qr";
import { makeBackup } from "@/lib/backup";
import { channelsForBackup } from "@/lib/oldchannel";
import { requestFunding, signInTab, submitWhenSigned } from "@/lib/joyfund";
import { TitleCard } from "@/components/TitleCard";
import { SelfRelease } from "@/components/SelfRelease";
import { hex32 } from "@/lib/hex32";
import { api, buyerToken, ckb, lenderTokenKey, money, CKB, EXPLORER_TX, type Agreement, type Receipt } from "@/lib/api";
import { useJump } from "@/lib/jump";
import { createKeys, hasStoredKeys, storedMethod, unlockKeys, type NodeKeys } from "@/lib/keystore";
import { hex, isReady, startBrowserNode, watchAddress, type FiberNode, type UdtScript } from "@/lib/fiber";
import { checkInvoice, pinnedTerms, swappedInvoice } from "@/lib/guard";
import { applyCompletion, applyCredential, applyDayPass, bikeMode, initBike, loadBike, type BikeState } from "@/lib/bike";

const CHANNEL_FUNDING = 500n * CKB; // from the 600 testnet CKB starter funds; rest covers fees
const MAX_FEE = CKB / 10n;
interface GraceReq { id: string; days: number; status: "pending" | "approved" | "declined"; pass?: import("@titlo/ckb").SignedDayPass }
type Funding = { address: string; txHash: string; already: boolean; tngnUnits?: string };
type Phase = "keys" | "starting" | "channel" | "ready";
interface PaidReceipt { j: number; link: string; paymentHash: string; units: number; amount: string; at: string; bike: string }
interface HeldPayment { j: number; paymentHash: string; units: number; amount: string; at: string }
type HubInfo = { hub_pubkey: string; hub_wss_multiaddr: string; hop_hints: unknown[]; hop_hints_tngn?: unknown[]; tngn?: { script: UdtScript } | null };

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
  const addrRef = useRef("");
  /** One-time setup progress: 0 = not running, 1 wallet, 2 test money, 3 payment line. */
  const [stage, setStage] = useState(0);
  const [channel, setChannel] = useState<any>(null);
  const [paid, setPaid] = useState<PaidReceipt[]>([]);
  /** Nothing is saved until the saved copy has been read, so an empty start never overwrites it. */
  const [restored, setRestored] = useState(false);
  const [bike, setBike] = useState<BikeState | null>(null);
  const [held, setHeld] = useState<HeldPayment[]>([]);
  const [retMsg, setRetMsg] = useState("");
  const [logCheck, setLogCheck] = useState<{ ok: boolean; count: number; reason?: string } | null>(null);
  const [graceReq, setGraceReq] = useState<GraceReq | null>(null);
  const [payLink, setPayLink] = useState("");
  const [signId, setSignId] = useState("");
  const stopSign = useRef(false);
  const [closedMsg, setClosedMsg] = useState("");
  const [swapMsg, setSwapMsg] = useState("");
  const lockRef = useRef<import("@titlo/ckb").ccc.Script | null>(null);
  const keysRef = useRef<NodeKeys | null>(null);
  const node = useRef<FiberNode | null>(null);
  const hub = useRef<HubInfo | null>(null);
  const isTngn = () => a?.currency === "tNGN";
  const watchdog = useRef<ReturnType<typeof setInterval> | null>(null);
  const log = (s: string) => setLogs((l) => [...l.slice(-60), `${new Date().toISOString().slice(11, 19)} ${s}`]);

  const reload = async () => { const x = await api<Agreement>("GET", `/agreements/${id}`, { token: buyerToken(id) ?? undefined }); setA(x); return x; };
  useEffect(() => {
    setToken(buyerToken(id));
    reload().then((x) => setBike(initBike({ id: x.id, x0: x.x0, n: x.n, lenderPubkey: x.lenderCkbPubkey }))).catch((e) => setErr(e.message));
    checkLog().catch(() => undefined);
    api("GET", "/hub").then((h) => (hub.current = h)).catch((e) => setErr(e.message));
    const saved = localStorage.getItem(`titlo:receipts:${id.toLowerCase()}`);
    if (saved) setPaid(JSON.parse(saved));
    const savedHeld = localStorage.getItem(`titlo:held:${id.toLowerCase()}`);
    if (savedHeld) setHeld(JSON.parse(savedHeld));
    setRestored(true);
    checkGrace().catch(() => undefined);
    const t = setInterval(() => setBike(loadBike(id)), 5000), g = setInterval(() => checkGrace().catch(() => undefined), 10_000);
    return () => { clearInterval(t); clearInterval(g); };
  }, [id]);
  // The node lives in this page: leaving mid-step stops a channel opening or a payment halfway. Warn, and keep the screen on.
  useEffect(() => {
    if (!busy || !node.current) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    let lock: WakeLockSentinel | undefined, over = false;
    navigator.wakeLock?.request("screen").then((l) => { if (over) void l.release(); else lock = l; }).catch(() => undefined);
    addEventListener("beforeunload", stay);
    return () => { over = true; removeEventListener("beforeunload", stay); lock?.release().catch(() => undefined); };
  }, [busy]);
  useEffect(() => { if (restored) localStorage.setItem(`titlo:receipts:${id.toLowerCase()}`, JSON.stringify(paid)); }, [paid, id, restored]);
  useEffect(() => { if (restored) localStorage.setItem(`titlo:held:${id.toLowerCase()}`, JSON.stringify(held)); }, [held, id, restored]);
  // Held (cooling-off) payments: the receipt arrives when the lender settles at the window end; a return refunds them.
  useEffect(() => {
    if (phase !== "ready" || !held.length) return;
    const t = setInterval(async () => {
      const n = node.current; if (!n) return;
      for (const h of [...held].sort((x, y) => x.j - y.j)) {
        try {
          const p = await n.invokeCommand("get_payment", [{ payment_hash: h.paymentHash }]);
          if (p.status === "Success" && p.payment_preimage) {
            // Held payment settled. Its preimage is an independent random value (not a chain link); the ownership
            // link and the access credential come from the lender after it reconciles the settlement.
            const v = await credentialFor(h.j);
            const link = await linkFor(h.paymentHash);
            log(`held payment settled → link ${h.j} credited; bike ${v.ok ? "accepted the new credential" : "rejected: " + v.reason}`);
            setPaid((x) => [{ j: h.j, link: link ?? "", paymentHash: h.paymentHash, units: h.units, amount: h.amount, at: new Date().toISOString(), bike: v.ok ? "unlocked" : v.reason }, ...x]);
            setHeld((x) => x.filter((y) => y.paymentHash !== h.paymentHash));
            setBike(loadBike(id));
          } else if (p.status === "Failed") {
            log(`held payment j=${h.j} returned to you (hold cancelled)`);
            setHeld((x) => x.filter((y) => y.paymentHash !== h.paymentHash));
          }
        } catch { /* node busy; retry */ }
      }
      reload().catch(() => undefined);
    }, 8000);
    return () => clearInterval(t);
  }, [phase, held, id]);

  async function boot(keys: NodeKeys) {
    keysRef.current = keys;
    setPhase("starting");
    const h = hub.current!;
    const n = await startBrowserNode(keys, h.hub_wss_multiaddr, log, h.tngn?.script ?? null, await watchAddress(keys, (w) => api<{ url: string }>("GET", `/agreements/${id}/watchtower?watch_id=${w}`, { token: token! }).then((r) => r.url)));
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
    setNodeAddr(addr); addrRef.current = addr; lockRef.current = lock;
    log(`node CKB address ${addr.slice(0, 20)}…`);
    return refreshChannel();
  }

  async function refreshChannel() {
    const n = node.current!, h = hub.current!;
    const r = await n.invokeCommand("list_channels", [{ pubkey: h.hub_pubkey }]);
    // A tNGN agreement pays over the tNGN channel, a CKB agreement over the CKB channel.
    const tArgs = h.tngn?.script.args.toLowerCase();
    const mine = (r.channels ?? []).filter((c: any) => (isTngn() ? c.funding_udt_type_script?.args?.toLowerCase() === tArgs : !c.funding_udt_type_script));
    const ch = mine.find(isReady) ?? mine[0] ?? null;
    setChannel(ch);
    setPhase(ch && isReady(ch) ? "ready" : "channel");
    return ch;
  }

  /** One tap does the whole setup. `auto` false stops after the wallet starts, so the buyer can pick how to fund it. */
  async function unlock(auto = true) {
    setErr(""); setBusy("Waiting for your fingerprint…");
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
      setStage(1); setBusy("Starting your wallet…");
      const ch = await boot(keys);
      const x = a!.status;
      if (!(ch && isReady(ch)) && auto && a!.acceptance && !x.completed && !x.returned_at) {
        if (ch && !/CLOSED|SHUTTING/i.test(ch.state?.state_name ?? "")) { setStage(3); setBusy("Opening your payment line…"); await waitReady(); } // a channel from an earlier try is still opening
        else if (!paid.length) await openChannel();
      }
    } catch (e) { setErr((e as Error).message); setPhase((p) => (p === "starting" ? "keys" : p)); }
    setStage(0); setBusy("");
  }

  async function openChannel() {
    setErr("");
    try {
      const n = node.current!, h = hub.current!;
      const opening = await refreshChannel(); // a second tap must not open a second channel
      if (opening && !/CLOSED|SHUTTING/i.test(opening.state?.state_name ?? "")) { setStage(3); setBusy("Opening your payment line…"); await waitReady(); setStage(0); setBusy(""); return; }
      setStage(2); setBusy("Adding free test money…");
      const f = await api<Funding>("POST", `/agreements/${id}/node-funding`, { token: token!, body: { address: addrRef.current } });
      if (f.address !== addrRef.current && (await nodeBalance()).ckb === 0n) throw new Error("The starter money is in your JoyID wallet. Use “Use my JoyID wallet instead”.");
      log(`starter funds ${f.already ? "already sent" : "sent"}: ${f.txHash.slice(0, 18)}…${f.tngnUnits ? ` incl. ${money(f.tngnUnits, "tNGN")}` : ""}`);
      const udt = isTngn() ? h.tngn?.script : undefined;
      if (isTngn() && (!udt || !f.tngnUnits)) throw new Error("tNGN funding not available on this server");
      // After an old channel was closed, the node holds what is left rather than the full starter amount.
      const have = await nodeBalance();
      const tok = have.tngn && have.tngn < BigInt(f.tngnUnits ?? 0) ? have.tngn : BigInt(f.tngnUnits ?? 0);
      if (udt && f.already && tok < 100_000n) throw new Error(`Your node holds ${money(tok, "tNGN")}. The hub needs at least ${money(100_000n, "tNGN")} to open a channel. Someone else can still pay for you.`);
      const openArgs = udt ? { pubkey: h.hub_pubkey, funding_amount: hex(tok), funding_udt_type_script: udt } : { pubkey: h.hub_pubkey, funding_amount: hex(CHANNEL_FUNDING) };
      setStage(3); setBusy("Opening your payment line…");
      let o: any = null;
      for (let i = 0; i < 10 && !o; i++) {
        try { o = await n.invokeCommand("open_channel", [openArgs]); }
        catch (e) {
          const m = (e as Error).message;
          if (!/Init message|not connected|feature not found/i.test(m) || i === 9) throw e;
          log("hub handshake pending → reconnect and retry");
          try { await n.invokeCommand("connect_peer", [{ address: h.hub_wss_multiaddr }]); } catch { /* already connecting */ }
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      log(`open_channel → temporary id ${String(o.temporary_channel_id).slice(0, 18)}…`);
      await waitReady();
    } catch (e) { setErr((e as Error).message); }
    setStage(0); setBusy("");
  }
  async function waitReady() {
    for (let i = 0; i < 120; i++) {
      const ch = await refreshChannel();
      if (ch && isReady(ch)) { log("channel ready"); return; }
      if (i % 10 === 0 && ch) log(`channel state: ${ch.state?.state_name ?? ch.state}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error("This is taking longer than usual. Press the button again: your test money is kept.");
  }
  /** What this phone's payment key holds on CKB, outside any channel. */
  async function nodeBalance() {
    const { ccc } = await import("@ckb-ccc/core");
    const args = hub.current?.tngn?.script.args.toLowerCase(); let ckb = 0n, tngn = 0n;
    for await (const c of new ccc.ClientPublicTestnet().findCellsByLock(lockRef.current!, undefined, true)) {
      ckb += c.cellOutput.capacity;
      if (args && c.cellOutput.type?.args.toLowerCase() === args) tngn += ccc.numLeFromBytes(ccc.bytesFrom(c.outputData).slice(0, 16));
    }
    return { ckb, tngn };
  }
  /** The buyer's own JoyID wallet pays for the channel; the signature happens in another tab. */
  async function openWithJoyId() {
    setErr(""); stopSign.current = false;
    try {
      const n = node.current!, h = hub.current!, joy = a!.buyerAddress;
      if (!joy) throw new Error("Accept the agreement with JoyID first.");
      setBusy("Sending testnet starter money to your JoyID wallet…");
      const f = await api<Funding>("POST", `/agreements/${id}/node-funding`, { token: token!, body: { address: joy } });
      if (f.address !== joy) throw new Error("The starter money already went to this phone's payment node. Use “Get ready to pay”.");
      log(`starter funds ${f.already ? "already in" : "sent to"} the JoyID wallet: ${f.txHash.slice(0, 18)}…`);
      const udt = isTngn() ? h.tngn?.script : undefined;
      if (isTngn() && (!udt || !f.tngnUnits)) throw new Error("tNGN funding not available on this server");
      setBusy("Preparing the channel with the hub…");
      const r = await requestFunding(n, h.hub_pubkey, joy, udt ? BigInt(f.tngnUnits!) : CHANNEL_FUNDING, isTngn() ? "tNGN" : "CKB", udt ?? undefined);
      log(`funding transaction ready to sign for channel ${r.channelId.slice(0, 18)}…`);
      setSignId(r.channelId); setBusy("Waiting for your JoyID signature…");
      const s = await submitWhenSigned(n, r.channelId, r.tx, () => stopSign.current);
      log(`JoyID-funded channel: funding tx ${s.funding_tx_hash}`);
      setSignId(""); setStage(3); setBusy("Opening your payment line…");
      await waitReady();
    } catch (e) { setErr((e as Error).message); }
    setStage(0); setSignId(""); setBusy("");
  }
  /** Agreed close from this phone: the money goes to this phone's payment key within a minute or two. */
  async function closeChannel() {
    if (held.length) { setErr("A payment is still being held in this channel. Wait until it is taken or given back."); return; }
    if (!confirm("Close your payment channel? The money goes to your payment key on CKB. You can open a new channel with it later.")) return;
    setErr(""); setBusy("Closing the channel…");
    try {
      const n = node.current!;
      await n.invokeCommand("shutdown_channel", [{ channel_id: channel.channel_id, close_script: { code_hash: lockRef.current!.codeHash, hash_type: lockRef.current!.hashType, args: lockRef.current!.args }, fee_rate: hex(1020n) }]);
      const tngn0 = (await nodeBalance()).ckb;
      for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 3000)); if ((await nodeBalance()).ckb > tngn0) break; }
      const b = await nodeBalance();
      log(`channel closed; payment key holds ${ckb(b.ckb)}${b.tngn ? ` and ${money(b.tngn, "tNGN")}` : ""}`);
      setClosedMsg(`Closed. Your payment key holds ${b.tngn ? `${money(b.tngn, "tNGN")} and ` : ""}${ckb(b.ckb)}.`);
      await refreshChannel();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  /** Grace is the lender's decision: show the request, and hand an approved pass to the controller. */
  async function checkGrace() {
    const t = buyerToken(id); if (!t) return;
    const r = await api<{ grace?: GraceReq[] }>("GET", `/agreements/${id}/passes`, { token: t });
    const g = r.grace?.at(-1) ?? null;
    setGraceReq(g);
    if (g?.status === "approved" && g.pass && !loadBike(id)?.passIds?.includes(g.pass.pass_id)) { await applyDayPass(id, g.pass); setBike(loadBike(id)); }
  }
  async function inviteToPay(units: number) {
    setErr(""); setBusy("Making the payment link…");
    try {
      const inv = await api<{ payment_hash: string; kind?: string }>("POST", `/agreements/${id}/invoices`, { token: token!, body: { units } });
      setPayLink(`${location.origin}/pay?h=${inv.payment_hash}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  async function saveBackup() {
    setErr("");
    try {
      const url = URL.createObjectURL(new Blob([await makeBackup(keysRef.current!, { agreement_id: id, channels: await channelsForBackup(node.current!, hub.current!.hub_pubkey) })], { type: "application/json" }));
      const l = document.createElement("a"); l.href = url; l.download = `titlo-backup-${new Date().toISOString().slice(0, 10)}.json`; l.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { setErr((e as Error).message); }
  }

  const terms = () => pinnedTerms(id, a!.onchain.agreementTx, a!.lenderCkbPubkey);
  /** Shows that a swapped invoice is refused before any payment. Nothing leaves this phone. */
  async function swapTest() {
    setErr(""); setSwapMsg(""); setBusy("Making an invoice that pays someone else…");
    try {
      const n = node.current!, t = await terms(), bad = await checkInvoice(n, id, t, await swappedInvoice(n, id, t, hex));
      setSwapMsg(bad.length ? `Refused before paying: ${bad.join("; ")}.` : "");
      if (!bad.length) setErr("The swapped invoice was not caught.");
      log(`swapped invoice ${bad.length ? `refused: ${bad.join("; ")}` : "NOT refused"}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function pay(days: number, hold = false) {
    setErr("");
    const n = node.current!;
    try {
      const st = (await reload()).status;
      const units = Math.max(days, st.min_units_next_invoice ?? 1);
      setBusy("Asking for the bill…");
      // A cancelled/expired invoice burns its hash forever; if this day count hits a burnt hash, step up
      // to the next payable count (the extra link is priced in, build spec §6.1) and show the real amount.
      let inv: { invoice: string; payment_hash: string; amount: string; link_index: number; units: number; nonce?: string; kind?: string; cooling_off_ends_at?: string } | null = null;
      for (let u = units; u < units + 5 && !inv; u++) {
        try { inv = await api("POST", `/agreements/${id}/invoices`, { token: token!, body: { units: u, ...(hold ? { kind: "hold" } : {}) } }); }
        catch (e) { if ((e as { code?: string }).code !== "invoice_exists") throw e; log(`${u} day(s) not payable (burnt hash) → trying ${u + 1}`); }
      }
      if (!inv) throw new Error("no payable invoice found");
      setBusy("Checking the bill against your agreement…");
      const pinned = await terms(), bad = await checkInvoice(n, id, pinned, inv);
      const who = await lenderState(pinned.lenderKey, pinned.lenderNode);
      if (who.state === "not") bad.push(who.reason);
      log(who.state === "approved" ? `lender is on the register: ${who.approval.name}` : who.state === "unknown" ? "the register could not be read; the agreement check still applies" : "lender is not on the register");
      if (bad.length) throw new Error(`Not paid. This invoice is not the one you asked for: ${bad.join("; ")}.`);
      log("invoice checked against the agreement on CKB: lender's node, price, token, days, time left and one-time code are right");
      setBusy(`Paying for ${inv.units} day${inv.units === 1 ? "" : "s"}, ${money(inv.amount, a?.currency)}. Keep this page open…`);
      const h = await api<HubInfo>("GET", "/hub");
      const hints = isTngn() ? h.hop_hints_tngn : h.hop_hints;
      // routing-fee cap: 0.1 CKB, or 5 tNGN for token payments
      const s = await n.invokeCommand("send_payment", [{ invoice: inv.invoice, max_fee_amount: hex(isTngn() ? 500n : MAX_FEE), ...(hints?.length ? { hop_hints: hints } : {}) }]);
      if (inv.kind === "hold") {
        // Cooling-off: the money is held, not taken. The lender's day pass runs the asset meanwhile.
        setBusy("Payment held… waiting for the lender's node to receive it");
        let got = false;
        for (let i = 0; i < 60 && !got; i++) {
          const st2 = (await reload()).status;
          got = !!st2.holds_pending?.some((x) => x.day === inv!.link_index);
          if (!got) await new Promise((r) => setTimeout(r, 1500));
        }
        if (!got) throw new Error("held payment not received by the lender yet; if it never arrives, the payment is cancelled and the money comes back to your node");
        const ps = await api<{ passes: { day: number; pass: import("@titlo/ckb").SignedDayPass }[] }>("GET", `/agreements/${id}/passes`, { token: token! });
        const dp = ps.passes.find((x) => x.day === inv!.link_index);
        const v = dp ? await applyDayPass(id, dp.pass) : { ok: false, reason: "no day pass" };
        log(`held ${inv.units} day(s)${inv.cooling_off_ends_at ? ` (cooling-off until ${new Date(inv.cooling_off_ends_at).toLocaleString()})` : ""}; day pass ${v.ok ? "verified by bike controller → unlocked" : "rejected: " + v.reason}`);
        setHeld((x) => [...x, { j: inv!.link_index, paymentHash: s.payment_hash, units: inv!.units, amount: inv!.amount, at: new Date().toISOString() }]);
        setBike(loadBike(id));
        await refreshChannel();
        setBusy("");
        return;
      }
      let p = s;
      for (let i = 0; i < 90 && p.status !== "Success" && p.status !== "Failed"; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        p = await n.invokeCommand("get_payment", [{ payment_hash: s.payment_hash }]);
      }
      if (p.status !== "Success") throw new Error(`payment ${p.status}${p.failed_error ? ": " + p.failed_error : ""}`);
      let link: string | undefined = p.payment_preimage;
      if (link && inv.nonce) { // masked invoice: remove the public pad to get the ownership link
        const { unmaskPreimage } = await import("@titlo/core");
        link = await unmaskPreimage(link as `0x${string}`, id as `0x${string}`, inv.nonce as `0x${string}`);
      }
      log(`payment Success ${String(s.payment_hash).slice(0, 18)}… preimage ${link ? "received from own node" : "missing in get_payment"}`);
      if (!link) link = await linkFor(s.payment_hash);
      if (!link) throw new Error("no receipt preimage");
      // Local check of the receipt against the agreement's x0 (nothing sent anywhere).
      const { verifyLink } = await import("@titlo/core");
      const okLocal = await verifyLink(link as `0x${string}`, inv.link_index, a!.x0 as `0x${string}`, { n: a!.n, version: a!.chainVersion ?? 1 });
      log(`receipt checked on this phone against x0: ${okLocal ? "valid" : "INVALID"}`);
      const v = await credentialFor(inv.link_index);
      log(v.ok ? `bike controller accepted the lender-signed access credential → unlocked` : `bike controller rejected: ${v.reason}`);
      setBike(loadBike(id));
      setPaid((x) => [{ j: inv!.link_index, link: link!, paymentHash: s.payment_hash, units: inv!.units, amount: inv.amount, at: new Date().toISOString(), bike: v.ok ? "unlocked" : v.reason }, ...x]);
      requestAnimationFrame(() => document.getElementById("paid")?.scrollIntoView({ behavior: "smooth", block: "center" }));
      await reload();
      await refreshChannel();
      checkLog().catch(() => undefined);
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function grace() {
    setErr(""); setBusy("Requesting a grace day…");
    try {
      await api("POST", `/agreements/${id}/grace`, { token: token!, body: { days: 1, reason: "buyer requested a grace day" } });
      log("grace request sent to the lender");
      await checkGrace();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  /** Buyer-only: the chain link credited for a payment (from the lender, after reconciliation). */
  async function linkFor(paymentHash: string): Promise<string | undefined> {
    for (let i = 0; i < 10; i++) {
      const r = await api<{ receipts: Receipt[] }>("GET", `/agreements/${id}/receipts`, { token: token! });
      const l = r.receipts.find((x) => x.paymentHash === paymentHash)?.link;
      if (l) return l;
      await new Promise((res) => setTimeout(res, 1500));
    }
    return undefined;
  }
  /** Fetch the newest access credential once the ledger credits link j, and hand it to the bike controller. */
  async function credentialFor(j: number) {
    for (let i = 0; i < 20; i++) {
      const c = await api<{ credential: import("@titlo/ckb").SignedAccessCredential | null; units_credited: number; completion?: import("@titlo/ckb").SignedCompletion | null }>("GET", `/agreements/${id}/credential`, { token: token! });
      if (c.credential && c.units_credited >= j) {
        const v = await applyCredential(id, c.credential);
        if (c.completion) { const f = await applyCompletion(id, c.completion); log(f.ok ? "completion authorisation checked → unlocked for good" : `completion authorisation refused: ${f.reason}`); }
        setBike(loadBike(id)); return v;
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
    return { ok: false as const, reason: "no credential issued yet" };
  }

  async function refused() {
    if (!confirm("Record that the lender refused today's payment? The record on CKB testnet is public and cannot be deleted.")) return;
    setErr(""); setBusy("Recording the refused payment…");
    try {
      const r = await api<{ txHash?: string }>("POST", `/agreements/${id}/attempts`, { token: token!, body: { amount: a!.unitPrice, method: "fiber" } });
      setRetMsg("Refused payment recorded."); log(`refused payment recorded on CKB ${r.txHash ?? ""}`);
      await checkLog();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  /** Check the lender-signed receipt log in this browser: signatures, order, links between entries. */
  async function checkLog() {
    const t = buyerToken(id); if (!t) return;
    const r = await api<{ log: import("@titlo/ckb").SignedReceiptEvent[]; log_head: string | null; lender_pubkey: string }>("GET", `/agreements/${id}/receipts`, { token: t });
    if (!r.log?.length) return;
    const { verifyReceiptLog } = await import("@titlo/ckb");
    setLogCheck(await verifyReceiptLog(r.log, r.lender_pubkey, id, r.log_head ?? undefined));
  }

  async function returnProduct() {
    if (!confirm("Return the product as faulty? This ends the agreement.")) return;
    setErr(""); setBusy("Returning the product…");
    try {
      const r = await api<{ in_cooling_off: boolean; holdsCancelled: string[]; refundAmount: string; status: string }>("POST", `/agreements/${id}/returns`, { token: token!, body: { reason: "faulty_product" } });
      const m = r.in_cooling_off
        ? `Returned in the cooling-off window: ${r.holdsCancelled.length} held payment(s) cancelled, all that money comes back to your node.`
        : `Returned after the window: refund ${money(r.refundAmount, a?.currency)} (days paid minus days used), status ${r.status}.`;
      setRetMsg(m); log(m);
      await reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function releaseDeposit() {
    setErr(""); setBusy("Preparing the deposit release (≈1 min: funds a small CKB cell for your signature)…");
    try {
      const r = await api<{ tx: unknown; already?: boolean; tx_hash?: string }>("GET", `/agreements/${id}/return/release`, { token: token! });
      if (r.already) { setRetMsg(`Deposit already released: ${r.tx_hash}`); setBusy(""); return; }
      // JoyID needs a popup, which this isolated page cannot open, so the signature happens in another tab.
      const sid = hex32();
      stopSign.current = false; setSignId(sid); setBusy("Waiting for your JoyID signature…");
      const signed = await signInTab({ kind: "deposit", tx: r.tx, address: a!.buyerAddress!, amount: a!.deposit, currency: a!.currency ?? "CKB", expires: Date.now() + 280_000 }, sid, () => stopSign.current);
      setSignId("");
      setBusy("Lender co-signs and sends it to CKB testnet (≈30 s)…");
      const s = await api<{ tx_hash: string }>("POST", `/agreements/${id}/return/release`, { token: token!, body: { tx: signed } });
      setRetMsg(`Deposit released to your wallet; title returned to the lender. Tx ${s.tx_hash}`);
      log(`deposit release tx ${s.tx_hash}`);
      await reload();
    } catch (e) { setErr((e as Error).message); }
    setSignId("");
    setBusy("");
  }
  // The dashboard links here with a day count to highlight, or to one section. Neither one pays anything.
  const [want, setWant] = useState(1);
  useEffect(() => { const d = Number(new URLSearchParams(location.search).get("days")); if (d === 3 || d === 7) setWant(d); }, []);
  const loaded = !!a;
  useJump(loaded);
  const shareUrl = (r: PaidReceipt) => a?.onchain.agreementTx ? `/verify?a=${a.onchain.agreementTx}&j=${r.j}&x=${r.link}` : null;

  if (!a) return <main><p className="muted">{err || "Loading…"}</p></main>;
  const st = a.status;
  const pct = Math.min(100, Number((BigInt(st.total_paid) * 1000n) / BigInt(a.hpPrice)) / 10);
  const mode = bike ? bikeMode(bike) : "locked";
  const signCard = <><a className="btn" href={`/sign#${signId}`} target="_blank" rel="noopener">Sign in JoyID (opens a new tab)</a><p className="muted">Keep this tab open and come back to it after signing. You have about 4 minutes.</p><button className="secondary" onClick={() => { stopSign.current = true; }}>Cancel</button></>;
  const device = <>
      {a.assetType === "solar" ? <a className="btn secondary" href={`/sim/solar/${id}`}>Open my solar device and codes (simulated)</a> : <div className="card">
        <div className="badges"><span className="badge sim">Simulated</span> bike controller</div>
        <div className={mode === "locked" ? "device" : "device on"}><Motorbike size={44} strokeWidth={1.5} aria-hidden="true" /></div>
        <p className="big" style={{ textAlign: "center" }}>
          {mode === "unlocked-forever" ? "Unlocked permanently" : mode === "unlocked" ? "Unlocked" : mode === "day-pass" ? "Unlocked (day pass)" : mode === "grace" ? "Grace period" : mode === "lock-when-stopped" ? "Will lock when stopped" : "Locked"}
        </p>
        {bike && bike.paidUntil > 0 && <p className="muted" style={{ textAlign: "center" }}>Paid until {new Date(bike.paidUntil).toLocaleString()} · last verified link j={bike.jLast}</p>}
      </div>}

  </>;
  return (
    <main className="docked">
      <BuyerNav id={id} />
      <div className="badges"><span className="badge testnet">Testnet</span><span className="badge testnet">Fiber testnet (Fibt) · {a.currency === "tNGN" ? "tNGN (testnet), not redeemable" : "testnet CKB"}</span></div>
      <h1>{a.assetDescription}</h1>
      {BigInt(st.recovery_pending ?? "0") > 0n && <p className="badge testnet">Recovery pending: {money(st.recovery_pending!, a.currency)}. The lender sent it; it is not yours until it arrives.</p>}
      {graceReq && !st.completed && <p className={`badge ${graceReq.status === "approved" ? "ok" : graceReq.status === "declined" ? "bad" : "testnet"}`} role="status">Grace request for {graceReq.days} day(s): {graceReq.status === "pending" ? "waiting for the lender" : graceReq.status}</p>}
      {!token && <p className="badge bad">Open your lender&apos;s link first (buyer key missing).</p>}

      {a.acceptance && !st.completed && !st.returned_at && <Guide at={phase === "ready" || mode !== "locked" ? (mode === "locked" ? 3 : 5) : 2} />}
      {!a.acceptance && <div className="card"><h2>Sign the agreement first</h2><a className="btn" href={`/a/${id}`}>Read and sign</a></div>}
      {stage > 0 && <div className="card"><Setup stage={stage} /></div>}
      {stage === 0 && phase === "keys" && a.acceptance && (
        <div className="card">
          <h2>{hasStoredKeys() ? "Open your wallet" : "Get ready to pay"}</h2>
          <p>{hasStoredKeys() ? "Use your fingerprint to open the wallet on this phone." : "One tap sets up a wallet on this phone and adds free test money. Your fingerprint protects it. It takes 2 to 3 minutes, once."}</p>
          {(needPass || storedMethod() === "passphrase") && <label>{storedMethod() === "passphrase" ? "Your passphrase" : "This device needs a passphrase instead of a fingerprint. Choose one (8 characters or more)"}<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>}
          <button disabled={!!busy || !token || ((needPass || storedMethod() === "passphrase") && pass.length < 8)} onClick={() => unlock()}>{busy || (hasStoredKeys() ? "Open my wallet" : "Get ready to pay")}</button>
          {a.buyerAddress && !busy && <details><summary className="muted">Other ways to set up</summary><button className="secondary" disabled={!token || ((needPass || storedMethod() === "passphrase") && pass.length < 8)} onClick={() => unlock(false)}>Use my JoyID wallet instead</button></details>}
        </div>
      )}
      {stage === 0 && phase === "starting" && <div className="card"><p role="status">{busy || "Starting…"}</p></div>}
      {stage === 0 && phase === "channel" && (
        <div className="card">
          <h2>Almost ready</h2>
          <p>Your wallet is open. It still needs a payment line to the lender, which takes 2 to 3 minutes.</p>
          {!signId && <button disabled={!!busy || !nodeAddr} onClick={openChannel}>{busy || (err ? "Try again" : "Open my payment line")}</button>}
          {a.buyerAddress && !signId && <button className="secondary" disabled={!!busy || !nodeAddr} onClick={openWithJoyId}>Use my JoyID wallet instead</button>}
          {signId && signCard}
          {closedMsg && <p className="note ok" role="status">{closedMsg}</p>}
        </div>
      )}
      {paid.length > 0 && <div className="card" id="paid"><h2>{mode === "locked" ? "Paid. Your receipt is saved" : `Paid. Your ${a.assetType === "solar" ? "kit" : a.assetType} is unlocked`}</h2>
        <p>You now hold a receipt that anyone can check.</p>
        {shareUrl(paid[0]!) && <a className="btn" href={shareUrl(paid[0]!)!} target="_blank" rel="noreferrer">Check my receipt</a>}
        {typeof localStorage !== "undefined" && localStorage.getItem(lenderTokenKey(id)) && <a className="btn secondary" href={`/lender?demo=${id}`}>See what the lender sees</a>}</div>}
      {paid.length > 0 && device}
      {phase === "ready" && (
        <div className="card">
          <h2>{paid.length || (st.units_credited ?? st.units_paid) ? "Pay for more days" : "Pay for your first day"}</h2>
          <p className="muted">Test money left: {money(BigInt(channel.local_balance), a.currency)}</p>
          {st.cooling_off?.active && <p className="muted"><span className="badge">Cooling-off</span> Until {new Date(st.cooling_off.ends_at).toLocaleString()} your payments are held, not taken: return a faulty product and all of it comes back. The lender settles them when the window ends.</p>}
          <div className="grid3">
            <button className={want === 1 ? "" : "secondary"} disabled={!!busy || st.completed || !!st.returned_at} onClick={() => pay(1)}>Today<br /><small>{money(BigInt(a.unitPrice), a.currency)}</small></button>
            <button className={want === 3 ? "" : "secondary"} disabled={!!busy || st.completed || !!st.returned_at} onClick={() => pay(3)}>3 days<br /><small>{money(3n * BigInt(a.unitPrice), a.currency)}</small></button>
            <button className={want === 7 ? "" : "secondary"} disabled={!!busy || st.completed || !!st.returned_at} onClick={() => pay(7)}>1 week<br /><small>{money(7n * BigInt(a.unitPrice), a.currency)}</small></button>
          </div>
          {held.filter((h) => !st.holds_pending?.some((x) => x.day === h.j)).length > 0 && <p className="badge testnet">Recovery pending or settling: waiting for your own node to confirm</p>}
          {held.length > 0 && <p className="muted">Held, not taken yet: {held.map((h) => `${h.units} day(s) (link ${h.j})`).join(", ")}. Receipts arrive when the lender settles.</p>}
          {busy && <p className="note testnet" role="status">{busy}</p>}
        </div>
      )}
      {err && <p className="note bad" role="alert">{err}</p>}
      {!paid.length && device}
      <div className="card">
        <div className="bar"><i style={{ width: `${pct}%` }} /><b style={{ left: `${(a.threshold.num / a.threshold.den) * 100}%` }} /></div>
        <p className="muted">{money(st.total_paid, a.currency)} of {money(a.hpPrice, a.currency)} · {st.units_credited ?? st.units_paid}/{a.n} days credited {st.protected && <span className="badge ok">Protected</span>}</p>
      </div>

      <details className="card more" id="more" open={!!st.returned_at || undefined}><summary>More options</summary>
        <p className="muted">Hold a payment, ask for grace, return the product, back up your wallet, or let someone else pay.</p>
      {phase === "ready" && <>
          {!st.cooling_off?.active && <button className="secondary" disabled={!!busy || st.completed || !!st.returned_at} onClick={() => pay(1, true)}>Pay today, but hold it until the day is delivered</button>}
      </>}
      {token && !st.completed && <button id="grace" className="secondary" disabled={!!busy} onClick={grace} hidden={graceReq?.status === "pending"}>Ask the lender for a grace day</button>}
      {phase === "ready" && token && a.acceptance && !st.returned_at && <SidePay id={id} a={a} token={token} node={node.current!} terms={terms} log={log} after={refreshChannel} disabled={!!busy}
        hints={async () => { const h = await api<HubInfo>("GET", "/hub"); return isTngn() ? h.hop_hints_tngn : h.hop_hints; }} />}

      {token && a.acceptance && !st.completed && !st.returned_at && !st.cooling_off?.active && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Someone else pays</h2>
          <p className="muted">A relative or a payment agent scans this. The days go on your agreement.</p>
          <div className="grid2"><button className="secondary" disabled={!!busy} onClick={() => inviteToPay(1)}>1 day</button><button className="secondary" disabled={!!busy} onClick={() => inviteToPay(3)}>3 days</button></div>
          {payLink && <><Qr text={payLink} label="Payment link" /><p className="mono">{payLink}</p><button className="secondary" onClick={() => navigator.clipboard.writeText(payLink)}>Copy link</button><p className="muted">Works for 1 hour. Making a new payment cancels it.</p></>}
        </div>
      )}
      {phase !== "keys" && phase !== "starting" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Backup</h2>
          <p className="muted">Saves your payment key, receipts and agreement in one encrypted file. It opens only with {storedMethod() === "prf" ? "your passkey" : "your passphrase"}. {channel ? "It can also get your money back from this channel if you lose the phone, after about 4 hours." : "Open your payment channel first, so the backup covers its money too."}</p>
          <button className="secondary" onClick={saveBackup}>Save an encrypted backup</button>
          {phase === "ready" && <button className="secondary" disabled={!!busy} onClick={swapTest}>Safety test: try a swapped invoice</button>}
          {swapMsg && <p className="badge ok" role="status">{swapMsg}</p>}
          {phase === "ready" && <button className="secondary" disabled={!!busy} onClick={closeChannel}>Close my channel and take the money out</button>}
        </div>
      )}
      {token && <a className="btn secondary" href={`/a/${id}/help`}>Help, rights pack and sharing</a>}

      {token && !st.completed && (
        <div className="card" id="fault">
          <h2 style={{ marginTop: 0 }}>Faulty product?</h2>
          {!st.returned_at
            ? <><p className="muted">{st.cooling_off?.active ? "You are in the cooling-off window: your payments are only held, so returning cancels them and your node gets the money back." : "After the cooling-off window your payments are settled: a refund (days paid minus days used) is a payment the lender's node sends. It is not guaranteed."} Your deposit is then released to your wallet with your JoyID signature.</p>
                <button className="secondary" disabled={!!busy} onClick={returnProduct}>Return product</button></>
            : st.deposit_returned_tx
              ? <p className="muted">Returned {new Date(st.returned_at).toLocaleString()}. Deposit released: <a className="mono" href={EXPLORER_TX + st.deposit_returned_tx} target="_blank" rel="noreferrer">{st.deposit_returned_tx.slice(0, 18)}…</a></p>
              : <><p className="muted">Returned {new Date(st.returned_at).toLocaleString()}. Release your deposit: you and the lender both sign (titlo-lock co-sign path).</p>
                  <button disabled={!!busy} onClick={releaseDeposit}>Release my deposit with JoyID</button>{signId && signCard}</>}
          {retMsg && <p className="muted">{retMsg}</p>}
        </div>
      )}

      {token && !st.completed && !st.returned_at && (
        <div className="card" id="refused">
          <h2 style={{ marginTop: 0 }}>Lender refused your payment?</h2>
          <p className="muted">Save a dated record of today&apos;s attempt on CKB testnet. It is your own statement: evidence that you tried, not a payment, and it does not change your balance.</p>
          <button className="secondary" disabled={!!busy} onClick={refused}>Record a refused payment</button>
        </div>
      )}
      </details>
      {logCheck && <p className={logCheck.ok ? "badge ok" : "badge bad"}>{logCheck.ok ? `Payment record checked on this phone: ${logCheck.count} signed entries, none missing or changed` : `Payment record problem: ${logCheck.reason}`}</p>}

      {(st.completed || paid.length > 0) && <TitleCard id={id} paid={st.completed} />}
      {st.completed && a.buyerAddress && <SelfRelease id={id} buyerAddress={a.buyerAddress} deposit={a.deposit} currency={a.currency} log={log} payKey={() => keysRef.current?.ckb ?? null}
        link={async () => paid.find((r) => r.j === a.n)?.link || ((await api<{ receipts: { j: number; link: string }[] }>("GET", `/agreements/${id}/receipts`, { token: token! })).receipts.find((r) => r.j === a.n)?.link ?? null)}
        signCard={(sid, cancel) => <><a className="btn" href={`/sign#${sid}`} target="_blank" rel="noopener">Sign in JoyID (opens a new tab)</a><button className="secondary" onClick={cancel}>Cancel</button></>} />}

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
              {shareUrl(r) && <details><summary className="muted">Show as a code</summary><Qr text={location.origin + shareUrl(r)} label="Receipt link" /></details>}
              {shareUrl(r) && <a className="btn secondary" href={shareUrl(r)!} target="_blank" rel="noreferrer">Verify / share this receipt</a>}
            </div>
          ))}
        </>
      )}
      {a.onchain.agreementTx && <p className="muted">Agreement on CKB: <a className="mono" href={EXPLORER_TX + a.onchain.agreementTx} target="_blank" rel="noreferrer">{a.onchain.agreementTx.slice(0, 18)}…</a></p>}
      <details><summary className="muted">Technical log</summary><div className="log">{logs.join("\n")}</div></details>
    </main>
  );
}
