// Connect buyer->hub, hub->lender and open CKB channels (1000 CKB each, opener side).
// Usage: node channels.mjs <hub multiaddr> <lender multiaddr>
import { rpc, rpcNoParams, hex, CKB, waitFor, channelTo, stateName, log } from "./lib.mjs";
const [hubAddr, lenderAddr] = process.argv.slice(2);
const info = {};
for (const n of ["hub", "lender", "buyer"]) info[n] = await rpcNoParams(n, "node_info");

await rpc("buyer", "connect_peer", { address: hubAddr });
await rpc("hub", "connect_peer", { address: lenderAddr });
await waitFor("peers", async () => {
  const b = (await rpcNoParams("buyer", "list_peers")).peers.some((p) => p.pubkey === info.hub.pubkey);
  const h = (await rpcNoParams("hub", "list_peers")).peers.some((p) => p.pubkey === info.lender.pubkey);
  return b && h;
});
log("peers connected");

const FUND = hex(1000n * CKB);
// Sequential: a node's funding cell is locked while its own funding tx is pending, so it cannot
// also contribute the acceptor reserve to another channel at the same time (seen in Phase 1).
for (const [from, to] of [["hub", "lender"], ["buyer", "hub"]]) {
  let c = await channelTo(from, info[to].pubkey);
  if (!c) {
    const pending = (await rpc(from, "list_channels", { pubkey: info[to].pubkey })).channels;
    if (pending.length) log(`${from}->${to} pending: ${pending.map((x) => stateName(x.state)).join(",")}`);
    else log(`${from}->${to} open_channel temporary_channel_id=${(await rpc(from, "open_channel", { pubkey: info[to].pubkey, funding_amount: FUND, public: true })).temporary_channel_id}`);
    c = await waitFor(`${from}->${to} ChannelReady`, () => channelTo(from, info[to].pubkey), { timeoutMs: 1_200_000, everyMs: 10_000 });
  }
  log(`${from}->${to} READY channel_id=${c.channel_id} outpoint=${c.channel_outpoint} local=${BigInt(c.local_balance)} remote=${BigInt(c.remote_balance)}`);
}
