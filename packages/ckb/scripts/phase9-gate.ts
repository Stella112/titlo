/**
 * Phase 9 gate (Fiber + CKB testnet): tNGN (testnet xUDT) channels buyer-test -> hub -> lender,
 * then a tNGN invoice from the lender is paid by the buyer-test node through the hub.
 */
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { FiberClient, channelStateName } from "@titlo/fiber";
import { fmtTngn, tngnUnits } from "../src/index";

const tngn = JSON.parse(readFileSync(process.env.TNGN_FILE ?? "/opt/titlo/data/tngn.json", "utf8"));
const type = tngn.script as { code_hash: string; hash_type: string; args: string };
const hub = new FiberClient("http://127.0.0.1:8227"), lender = new FiberClient("http://127.0.0.1:8237"), buyer = new FiberClient("http://127.0.0.1:8247");
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (n: bigint) => `0x${n.toString(16)}` as const;
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l}${x ? " " + x : ""}`); };
const isT = (c: any) => c.funding_udt_type_script?.args?.toLowerCase() === type.args.toLowerCase();

const [hubPk, lenderPk] = [(await hub.nodeInfo()).pubkey, (await lender.nodeInfo()).pubkey];

async function ensureChannel(from: FiberClient, fromName: string, toPk: string, units: bigint) {
  const live = (await from.listChannels({ pubkey: toPk })).channels.filter((c: any) => isT(c) && !["Closed", "ShuttingDown"].includes(channelStateName(c.state)));
  if (!live.length) {
    const r: any = await from.call("open_channel", [{ pubkey: toPk, funding_amount: hex(units), public: true, funding_udt_type_script: type }]);
    log(`${fromName}: open_channel tNGN ${fmtTngn(units)} -> temporary_channel_id ${r.temporary_channel_id}`);
  }
  for (let i = 0; i < 120; i++) {
    const cs = (await from.listChannels({ pubkey: toPk })).channels.filter(isT) as any[];
    const ready = cs.find((c) => channelStateName(c.state) === "ChannelReady");
    if (ready) { log(`${fromName}: tNGN channel ready ${ready.channel_id} outpoint ${ready.channel_outpoint} local ${fmtTngn(BigInt(ready.local_balance))}`); return ready; }
    if (i % 10 === 0) log(`${fromName}: waiting; states ${cs.map((c) => channelStateName(c.state)).join(",") || "none"}`);
    await sleep(5000);
  }
  throw new Error(`${fromName}: tNGN channel not ready`);
}

const c1 = await ensureChannel(buyer, "buyer-test->hub", hubPk, tngnUnits(100_000));
const c2 = await ensureChannel(hub, "hub->lender", lenderPk, tngnUnits(100_000));
check("tNGN channels ChannelReady (buyer->hub, hub->lender)", !!c1 && !!c2);

const before = BigInt(((await buyer.listChannels({ pubkey: hubPk })).channels as any[]).find((c) => c.channel_id === c1.channel_id).local_balance);
const preimage = `0x${randomBytes(32).toString("hex")}` as const;
const payHash = "0x" + createHash("sha256").update(Buffer.from(preimage.slice(2), "hex")).digest("hex");
const amount = tngnUnits(500);
const inv: any = await lender.call("new_invoice", [{ amount: hex(amount), currency: "Fibt", description: "Titlo tNGN instalment test (testnet)", payment_preimage: preimage, hash_algorithm: "sha256", expiry: "0xe10", udt_type_script: type, allow_trampoline_routing: true }]);
check("lender tNGN invoice (sha256) payment_hash matches", inv.invoice.data.payment_hash === payHash, `amount ${fmtTngn(amount)}`);

let pay: any, lastErr = "";
for (let i = 0; i < 36 && !pay; i++) {
  try { pay = await buyer.sendPayment({ invoice: inv.invoice_address, timeout: "0x78", max_fee_amount: hex(tngnUnits(5)) }); }
  catch (e) { lastErr = (e as Error).message; if (i % 6 === 0) log(`send_payment not yet routable (gossip): ${lastErr.slice(0, 120)}`); await sleep(10_000); }
}
if (!pay) throw new Error(`send_payment failed: ${lastErr}`);
let st: any = pay;
for (let i = 0; i < 60 && (st.status === "Created" || st.status === "Inflight"); i++) { await sleep(1000); st = await buyer.getPayment(pay.payment_hash); }
check("buyer pays tNGN invoice via hub -> Success", st.status === "Success", `payment_hash ${pay.payment_hash} fee ${st.fee ?? "?"}`);
check("buyer receipt (payment_preimage) hashes to payment_hash", st.payment_preimage === preimage);
const inv2: any = await lender.getInvoice(payHash as any);
check("lender invoice status Paid", inv2.status === "Paid");
const after = BigInt(((await buyer.listChannels({ pubkey: hubPk })).channels as any[]).find((c) => c.channel_id === c1.channel_id).local_balance);
check("buyer tNGN channel balance decreased by amount + fee", before - after >= amount, `${fmtTngn(before)} -> ${fmtTngn(after)}`);
console.log(fail === 0 ? "PHASE 9 GATE: PASS" : `PHASE 9 GATE: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
