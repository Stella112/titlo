/**
 * Corrections C4 and C29: run contracts/titlo-lock-v3 in ckb-debugger over mock transactions (all unlock paths + tamper cases),
 * and record cycles. Usage: tsx scripts/lock-v3-debugger-test.ts <ckb-debugger> <titlo-lock binary>
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { ccc } from "@ckb-ccc/core";

const [dbg, binPath] = process.argv.slice(2) as [string, string];
const bin = readFileSync(binPath);
const codeHash = ccc.hashCkb(bin);
const dir = mkdtempSync(join(tmpdir(), "titlo-lock-"));
const sha = (b: Buffer) => createHash("sha256").update(b).digest();
const hx = (b: Uint8Array) => ccc.hexFrom(b);
const u64 = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };

// v2 chain step (security review pt 1): H(x) = SHA256("TITLO/chain/v2" ‖ x)
const TAG = Buffer.from("TITLO/chain/v2");
const step = (b: Buffer) => sha(Buffer.concat([TAG, b]));
function chain(n: number) { const xs = [randomBytes(32)]; for (let i = 0; i < n; i++) xs.push(step(xs[xs.length - 1]!)); return { xN: xs[0]!, x0: xs[n]!, xs }; }
const other = (tag: number) => ccc.Script.from({ codeHash: "0x" + tag.toString(16).padStart(2, "0").repeat(32), hashType: "type", args: "0x" + "ab".repeat(20) });
const buyerLock = other(1), lenderLock = other(2), thiefLock = other(3);

const W = (1n << 63n) | 100n; // relative, 100 blocks
function titloLock(x0: Buffer, n: number, state = 0, window = W) {
  return ccc.Script.from({ codeHash, hashType: "data2", args: hx(Buffer.concat([x0, u64(BigInt(n)), Buffer.from(buyerLock.hash().slice(2), "hex"), Buffer.from(lenderLock.hash().slice(2), "hex"), u64(window), Buffer.from([state])])) });
}
const scriptJson = (s: ccc.Script) => ({ code_hash: s.codeHash, hash_type: s.hashType, args: s.args });
let seq = 0;
const op = () => ({ tx_hash: "0x" + (++seq).toString(16).padStart(64, "0"), index: "0x0" });

type Cell = { lock: ccc.Script; type?: ccc.Script | null; data?: string; ckb?: bigint };
type In = Cell & { since?: bigint };
function run(name: string, ins: In[], outs: Cell[], witnessLock: string | null, expect: number) {
  const inputs = ins.map((i) => ({ previous_output: op(), since: "0x" + (i.since ?? 0n).toString(16) }));
  const depOp = op();
  const cap = (c: Cell, d: bigint) => "0x" + ((c.ckb ?? d) * 10n ** 8n).toString(16);
  const mock = {
    mock_info: {
      inputs: ins.map((i, k) => ({ input: inputs[k], output: { capacity: cap(i, 1000n), lock: scriptJson(i.lock), type: i.type ? scriptJson(i.type) : null }, data: i.data ?? "0x", header: null })),
      cell_deps: [{ cell_dep: { out_point: depOp, dep_type: "code" }, output: { capacity: "0x" + (1000n * 10n ** 8n).toString(16), lock: scriptJson(lenderLock), type: null }, data: hx(bin), header: null }],
      header_deps: [],
    },
    tx: {
      version: "0x0", cell_deps: [{ out_point: depOp, dep_type: "code" }], header_deps: [], inputs,
      outputs: outs.map((o) => ({ capacity: cap(o, 1000n), lock: scriptJson(o.lock), type: o.type ? scriptJson(o.type) : null })),
      outputs_data: outs.map((o) => o.data ?? "0x"),
      witnesses: ins.map((_, k) => k === 0 && witnessLock !== null ? hx(ccc.WitnessArgs.from({ lock: witnessLock }).toBytes()) : "0x"),
    },
  };
  const f = join(dir, `${name.replace(/\W+/g, "_")}.json`);
  writeFileSync(f, JSON.stringify(mock));
  let out = "";
  try { out = execFileSync(dbg, ["--tx-file", f, "--script", "input.0.lock"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = String((e as { stdout?: string }).stdout ?? "") + String((e as { stderr?: string }).stderr ?? ""); }
  const code = Number(/Run result: (-?\d+)/.exec(out)?.[1] ?? NaN);
  const cycles = /All cycles: ([\d,]+\(?[^)\n]*\)?)/.exec(out)?.[1] ?? "?";
  const pass = code === expect;
  console.log(`${pass ? "PASS" : "FAIL"} ${name}: exit ${code} (want ${expect}) cycles ${cycles}`);
  if (!pass) { console.log(out.slice(0, 600)); process.exitCode = 1; }
}

const { xN, x0, xs } = chain(30);
const L = titloLock(x0, 30), P = titloLock(x0, 30, 1);
const m = (mode: number, x?: Buffer) => hx(Buffer.concat([Buffer.from([mode]), x ?? Buffer.alloc(0)]));
const sporeT = ccc.Script.from({ codeHash: "0x" + "5b".repeat(32), hashType: "data1", args: "0x" + "11".repeat(32) });
const otherSporeT = ccc.Script.from({ codeHash: "0x" + "5b".repeat(32), hashType: "data1", args: "0x" + "22".repeat(32) });
const xudtT = ccc.Script.from({ codeHash: "0x" + "25".repeat(32), hashType: "type", args: "0x" + "92".repeat(32) });
const amt = (v: bigint) => { const b = Buffer.alloc(16); b.writeBigUInt64LE(v); return hx(b); };
const title: In = { lock: L, type: sporeT, data: "0x" + "c0ffee".repeat(10), ckb: 400n };
const deposit: In = { lock: L, type: xudtT, data: amt(100_000n), ckb: 240n };
const to = (c: Cell, lock: ccc.Script, ckb = c.ckb): Cell => ({ lock, type: c.type, data: c.data, ckb });
const lender: In = { lock: lenderLock }, buyer: In = { lock: buyerLock };
const B = (c: Cell) => to(c, buyerLock), D = (c: Cell) => to(c, L), Q = (c: Cell) => to(c, P);
const pT: In = { ...title, lock: P }, pD: In = { ...deposit, lock: P }, aged = (c: In, s = W): In => ({ ...c, since: s });
const record = (units: bigint, root = x0, lock = lenderLock, tag = "TITLO/challenge/v1"): Cell => ({ lock, data: hx(Buffer.concat([Buffer.from(tag), root, u64(units), randomBytes(32)])) });

// Lender present: receipt + lender signature.
run("done: final receipt + lender signature, title and deposit to the buyer", [title, deposit, lender], [B(title), B(deposit), lender], m(0, xN), 0);
run("done: receipt alone, no lender signature", [title, deposit], [B(title), B(deposit)], m(0, xN), 14);
run("done: lender signs but the receipt is one day short", [title, deposit, lender], [B(title), B(deposit)], m(0, xs[1]!), 12);
run("done: payment hash instead of the receipt", [title, deposit, lender], [B(title), B(deposit)], m(0, sha(xN)), 12);
run("done: title sent to the lender", [title, deposit, lender], [to(title, lenderLock), B(deposit)], m(0, xN), 13);
run("done: title sent to a thief", [title, deposit, lender], [to(title, thiefLock), B(deposit)], m(0, xN), 13);
run("done: deposit sent to the lender", [title, deposit, lender], [B(title), to(deposit, lenderLock)], m(0, xN), 13);
run("done: another Spore swapped in", [title, deposit, lender], [{ ...B(title), type: otherSporeT }, B(deposit)], m(0, xN), 20);
run("done: title content changed", [title, deposit, lender], [{ ...B(title), data: "0x00" }, B(deposit)], m(0, xN), 21);
run("done: short deposit (100000 -> 1)", [title, deposit, lender], [B(title), { ...B(deposit), data: amt(1n) }], m(0, xN), 21);
run("done: token deposit replaced by plain CKB", [title, deposit, lender], [B(title), { ...B(deposit), type: null, data: "0x" }], m(0, xN), 20);
run("done: deposit missing", [title, deposit, lender], [B(title)], m(0, xN), 19);
run("done: deposit CKB cut by 1", [title, deposit, lender], [B(title), to(deposit, buyerLock, 239n)], m(0, xN), 18);
run("done: a bigger title cell cannot hide a deposit cut", [title, deposit, lender], [to(title, buyerLock, 500n), to(deposit, buyerLock, 140n)], m(0, xN), 18);
run("done: witness too short", [title, lender], [B(title)], m(0, xN.subarray(0, 31)), 11);
// Agreed by both (return or settlement).
run("agreed: both sign, title back to the lender", [title, deposit, lender, buyer], [to(title, lenderLock), B(deposit)], m(1), 0);
run("agreed: both sign while pending", [pT, pD, lender, buyer], [B(title), B(deposit)], m(1), 0);
run("agreed: lender alone", [title, lender], [to(title, lenderLock)], m(1), 14);
run("agreed: lender alone, no witness", [title, lender], [to(title, lenderLock)], null, 14);
run("agreed: buyer alone", [title, buyer], [B(title)], m(1), 14);
// Lender silent: start, wait, finish.
run("start: buyer moves both cells to pending", [title, deposit, buyer], [Q(title), Q(deposit), buyer], m(3, xN), 0);
run("start: without the buyer's signature", [title, deposit, lender], [Q(title), Q(deposit)], m(3, xN), 14);
run("start: receipt one day short", [title, deposit, buyer], [Q(title), Q(deposit)], m(3, xs[1]!), 12);
run("start: straight to the buyer, no window", [title, deposit, buyer], [B(title), B(deposit)], m(3, xN), 13);
run("start: pending cell with a shorter window", [title, deposit, buyer], [to(title, titloLock(x0, 30, 1, (1n << 63n) | 1n)), Q(deposit)], m(3, xN), 13);
run("start: pending cell with another buyer in the rules", [title, buyer], [to(title, ccc.Script.from({ codeHash, hashType: "data2", args: P.args.replace(buyerLock.hash().slice(2), thiefLock.hash().slice(2)) }))], m(3, xN), 13);
run("start: deposit cut", [title, deposit, buyer], [Q(title), { ...Q(deposit), data: amt(1n) }], m(3, xN), 21);
run("finish: after the window, nobody needs to sign", [aged(pT), aged(pD)], [B(title), to(deposit, buyerLock, 239n)], m(4), 0);
run("finish: one block early", [aged(pT, W - 1n), aged(pD, W - 1n)], [B(title), B(deposit)], m(4), 15);
run("finish: no waiting time at all", [pT, pD], [B(title), B(deposit)], m(4), 15);
run("finish: one of the two cells too young", [aged(pT), pD], [B(title), B(deposit)], m(4), 15);
run("finish: absolute since instead of relative", [aged(pT, 100n)], [B(title)], m(4), 15);
run("finish: title to the lender", [aged(pT), aged(pD)], [to(title, lenderLock), B(deposit)], m(4), 13);
run("finish: fee above 1 CKB", [aged(pT), aged(pD)], [B(title), to(deposit, buyerLock, 238n)], m(4), 18);
run("finish: skipping the start step", [aged(title), aged(deposit)], [B(title), B(deposit)], m(4), 22);
// Lender's challenge.
run("challenge: signed, with a published record of 29 of 30 days", [pT, pD, lender], [D(title), D(deposit), record(29n)], m(5), 0);
run("challenge: no record", [pT, pD, lender], [D(title), D(deposit)], m(5), 23);
run("challenge: record says all 30 days are paid", [pT, pD, lender], [D(title), D(deposit), record(30n)], m(5), 23);
run("challenge: record about another agreement", [pT, pD, lender], [D(title), D(deposit), record(29n, randomBytes(32))], m(5), 23);
run("challenge: record not held by the lender", [pT, pD, lender], [D(title), D(deposit), record(29n, x0, thiefLock)], m(5), 23);
run("challenge: not signed by the lender", [pT, pD, buyer], [D(title), D(deposit), record(29n)], m(5), 14);
run("challenge: lender keeps the title", [pT, pD, lender], [to(title, lenderLock), D(deposit), record(29n)], m(5), 13);
run("challenge: lender keeps the deposit", [pT, pD, lender], [D(title), to(deposit, lenderLock), record(29n)], m(5), 13);
// The old lender-only reclaim is gone.
run("reclaim: old path 0x02, lender, long after", [aged(title, (1n << 63n) | 9_999_999n), lender], [to(title, lenderLock)], m(2), 11);
run("reclaim: old path 0x02 while pending", [aged(pT, (1n << 63n) | 9_999_999n), lender], [to(title, lenderLock)], m(2), 11);
run("replay: receipt path on a pending cell", [pT, lender], [B(title)], m(0, xN), 22);
run("window of zero is refused", [{ ...title, lock: titloLock(x0, 30, 0, 0n) }, buyer], [to(title, titloLock(x0, 30, 1, 0n))], m(3, xN), 16);
for (const n of [365, 1460]) { const c = chain(n); const l = titloLock(c.x0, n); run(`cycles at N=${n}`, [{ ...title, lock: l }, { ...deposit, lock: l }, lender], [B(title), B(deposit)], m(0, c.xN), 0); }
console.log("code_hash (data2):", codeHash, "binary bytes:", bin.length);
