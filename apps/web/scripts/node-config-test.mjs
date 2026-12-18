/** Offline: the browser node's settings can be written out, and numbers and booleans stay plain. */
import * as YAML from "yaml";
const doc = YAML.parseDocument("fiber:\n  chain: testnet\n  announce_listening_addr: true\nckb:\n  udt_whitelist:\n    - name: RUSD\n      auto_accept_amount: 1000000000\n", { schema: "failsafe" });
doc.setIn(["fiber", "bootnode_addrs"], ["/ip4/1.2.3.4/tcp/1/ws"]);
doc.setIn(["fiber", "announce_listening_addr"], "false");
doc.addIn(["ckb", "udt_whitelist"], { name: "tNGN", script: { args: "0x00" }, cell_deps: [{ type_id: { args: "0x44" } }], auto_accept_amount: "100000" });
const out = doc.toString({ lineWidth: 0 }), v = YAML.parse(out);
const ok = v.fiber.announce_listening_addr === false && v.ckb.udt_whitelist[1].auto_accept_amount === 100000 && v.ckb.udt_whitelist[0].auto_accept_amount === 1000000000;
console.log(out, ok ? "NODE CONFIG: PASS" : "NODE CONFIG: FAIL"); process.exit(ok ? 0 : 1);
