// Phase 1 smoke gates (a)-(f) against live testnet nodes: buyer -> hub -> lender.
// Prints evidence lines for docs/build-log.md. Preimages printed here are throwaway test values.
import { rpc, rpcNoParams, hex, big, sha256, rand32, waitFor, log, CKB } from "./lib.mjs";

const info = {};
for (const n of ["hub", "lender", "buyer"]) info[n] = await rpcNoParams(n, "node_info");
const UNIT = 1n * CKB; // 1 CKB per test payment
const results = {};

async function buyerOutChannel() {
  const { channels } = await rpc("buyer", "list_channels", { pubkey: info.hub.pubkey });
  return channels.find((c) => (typeof c.state === "string" ? c.state : c.state.state_name) === "ChannelReady");
}
async function lenderInChannel() {
  const { channels } = await rpc("lender", "list_channels", { pubkey: info.hub.pubkey });
  return channels.find((c) => (typeof c.state === "string" ? c.state : c.state.state_name) === "ChannelReady");
}
async function invoiceStatus(hash) { return (await rpc("lender", "get_invoice", { payment_hash: hash })).status; }
async function payStatus(hash) { return rpc("buyer", "get_payment", { payment_hash: hash }); }
async function pay(invoice_address) {
  return rpc("buyer", "send_payment", { invoice: invoice_address, timeout: hex(120), max_fee_amount: hex(CKB / 10n) });
}
async function waitPay(hash, want) {
  return waitFor(`payment ${want}`, async () => { const p = await payStatus(hash); if (p.status === "Failed" && want !== "Failed") throw new Error(`payment failed: ${p.failed_error}`); return p.status === want ? p : null; }, { timeoutMs: 180_000 });
}
async function waitInv(hash, want) { return waitFor(`invoice ${want}`, async () => ((await invoiceStatus(hash)) === want ? want : null), { timeoutMs: 180_000 }); }
const HOLD = { expiry: hex(3600), final_expiry_delta: hex(24 * 3600 * 1000) }; // 1 h hold window, 24 h final TLC delta

// (a) chain-style invoice with sha256, paid; payer's preimage hashes to payment_hash
{
  const pre = rand32();
  const inv = await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", description: "titlo gate a", payment_preimage: pre, hash_algorithm: "sha256" });
  const hash = inv.invoice.data.payment_hash;
  if (hash !== sha256(pre)) throw new Error("(a) invoice hash != sha256(preimage)");
  await pay(inv.invoice_address);
  const p = await waitPay(hash, "Success");
  const ok = sha256(p.payment_preimage) === hash;
  results.a = ok;
  log(`(a) payment_hash=${hash} status=${p.status} fee=${big(p.fee)} payer_preimage=${p.payment_preimage} sha256(preimage)==payment_hash: ${ok} invoice=${await invoiceStatus(hash)}`);
}

// (b) hold -> Received -> cancel -> payer refunded (payment Failed, balance restored)
{
  const secret = rand32(); const hash = sha256(secret);
  const inv = await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", description: "titlo gate b", payment_hash: hash, hash_algorithm: "sha256", ...HOLD });
  const before = big((await buyerOutChannel()).local_balance);
  await pay(inv.invoice_address);
  await waitInv(hash, "Received");
  const held = await buyerOutChannel();
  log(`(b) hold Received; buyer local_balance before=${before} during=${big(held.local_balance)} offered_tlc=${big(held.offered_tlc_balance)}`);
  const c = await rpc("lender", "cancel_invoice", { payment_hash: hash });
  const p = await waitPay(hash, "Failed");
  const after = big((await waitFor("balance restored", async () => { const ch = await buyerOutChannel(); return big(ch.offered_tlc_balance) === 0n ? ch : null; })).local_balance);
  results.b = c.status === "Cancelled" && after === before;
  log(`(b) payment_hash=${hash} cancel_invoice status=${c.status} payment=${p.status} (${p.failed_error}) buyer local_balance after=${after} refunded=${after === before}`);
}

// (c) hold -> Received -> settle -> Paid; payer learns the preimage
{
  const secret = rand32(); const hash = sha256(secret);
  const inv = await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", description: "titlo gate c", payment_hash: hash, hash_algorithm: "sha256", ...HOLD });
  await pay(inv.invoice_address);
  await waitInv(hash, "Received");
  await rpc("lender", "settle_invoice", { payment_hash: hash, payment_preimage: secret });
  const p = await waitPay(hash, "Success");
  const st = await waitInv(hash, "Paid");
  results.c = p.payment_preimage === secret && st === "Paid";
  log(`(c) payment_hash=${hash} settle_invoice ok; payment=${p.status} payer_preimage==secret: ${p.payment_preimage === secret} invoice=${st}`);
}

// (d) keysend with custom_records (receiver has no RPC to read them in v0.10.1; see Corrections)
{
  const lb = big((await lenderInChannel()).local_balance);
  const records = { "0x1": "0x7469746c6f", "0x2": "0x" + Buffer.from("refund:gate-d").toString("hex") };
  const s = await rpc("buyer", "send_payment", { target_pubkey: info.lender.pubkey, amount: hex(UNIT), keysend: true, custom_records: records, timeout: hex(120), max_fee_amount: hex(CKB / 10n) });
  const p = await waitPay(s.payment_hash, "Success");
  const la = big((await waitFor("lender balance up", async () => { const ch = await lenderInChannel(); return big(ch.local_balance) > lb ? ch : null; })).local_balance);
  results.d = p.status === "Success" && la - lb === UNIT && Object.keys(records).length === Object.keys(p.custom_records ?? {}).length && Object.entries(records).every(([k, v]) => p.custom_records?.[k] === v);
  log(`(d) keysend payment_hash=${s.payment_hash} status=${p.status} sender custom_records=${JSON.stringify(p.custom_records)} lender local_balance +${la - lb}`);
}

// (e) chain-hash hold after cancel: hold on x_1 (hash x_0) cancelled, then invoice revealing x_2 (hash x_1)
{
  const x = [rand32()]; // build x_3 .. x_0 by hashing down
  for (let i = 0; i < 3; i++) x.unshift(sha256(x[0])); // x[0]=x_0, x[3]=x_3
  const holdInv = await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", description: "titlo gate e hold x1", payment_hash: x[0], hash_algorithm: "sha256", ...HOLD });
  await pay(holdInv.invoice_address);
  await waitInv(x[0], "Received");
  await rpc("lender", "cancel_invoice", { payment_hash: x[0] });
  await waitPay(x[0], "Failed");
  let reuse;
  try { await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", payment_hash: x[0], hash_algorithm: "sha256" }); reuse = "ACCEPTED (unexpected)"; }
  catch (e) { reuse = `rejected: ${e.rpc?.message ?? e.message}`; }
  const next = await rpc("lender", "new_invoice", { amount: hex(2n * UNIT), currency: "Fibt", description: "titlo gate e reveal x2", payment_preimage: x[2], hash_algorithm: "sha256" });
  const nh = next.invoice.data.payment_hash;
  await pay(next.invoice_address);
  const p = await waitPay(nh, "Success");
  const chainOk = nh === x[1] && sha256(sha256(p.payment_preimage)) === x[0];
  results.e = chainOk && reuse.startsWith("rejected");
  log(`(e) x_0=${x[0]} hold(hash=x_0) cancelled; reuse hash x_0 -> ${reuse}; invoice(preimage=x_2) payment_hash=${nh} ==x_1: ${nh === x[1]} payer_preimage=${p.payment_preimage} sha256^2(preimage)==x_0: ${chainOk}`);
}

// (f) hold expiry behaviour. Source (fiber/network.rs timeout_hold_tlc): once an invoice is Received,
// its `expiry` is ignored; the held TLC is only removed near the TLC's own expiry. So a hold deadline
// must be enforced by the lender backend calling cancel_invoice. This gate records both facts.
{
  const secret = rand32(); const hash = sha256(secret);
  const inv = await rpc("lender", "new_invoice", { amount: hex(UNIT), currency: "Fibt", description: "titlo gate f", payment_hash: hash, hash_algorithm: "sha256", expiry: hex(30), final_expiry_delta: hex(24 * 3600 * 1000) });
  await pay(inv.invoice_address);
  await waitInv(hash, "Received");
  const tlc = (await lenderInChannel()).pending_tlcs.find((t) => t.payment_hash === hash);
  log(`(f) hold Received; invoice expiry=30 s; held TLC expiry=${new Date(Number(big(tlc.expiry))).toISOString()}; waiting 30 s expiry + 2 x 60 s CheckChannels sweeps...`);
  await new Promise((r) => setTimeout(r, 160_000));
  const stillHeld = (await invoiceStatus(hash)) === "Received" && (await payStatus(hash)).status === "Inflight";
  const c = await rpc("lender", "cancel_invoice", { payment_hash: hash }); // backend-enforced deadline
  const p = await waitPay(hash, "Failed");
  results.f = stillHeld && c.status === "Cancelled";
  log(`(f) payment_hash=${hash} after 160 s (> invoice expiry): still held=${stillHeld}; backend cancel_invoice -> ${c.status}; payment=${p.status} (${p.failed_error})`);
}

log("RESULTS", JSON.stringify(results));
process.exit(Object.values(results).every(Boolean) ? 0 : 1);
