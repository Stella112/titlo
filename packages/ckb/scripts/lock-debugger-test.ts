/**
 * Phase 8 + security review: run contracts/titlo-lock v2 in ckb-debugger over mock transactions (all unlock paths + tamper cases),
 * and record cycles. Usage: tsx scripts/lock-debugger-test.ts <ckb-debugger> <titlo-lock binary>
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

function titloLock(x0: Buffer, n: number, timeout = 0n) {
  return ccc.Script.from({ codeHash, hashType: "data2", args: hx(Buffer.concat([x0, u64(BigInt(n)), Buffer.from(buyerLock.hash().slice(2), "hex"), Buffer.from(lenderLock.hash().slice(2), "hex"), u64(timeout)])) });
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
const L = titloLock(x0, 30);
const wA = (x: Buffer) => hx(Buffer.concat([Buffer.from([0]), x]));
// Title Spore (type = Spore script, args = spore id) and a tNGN deposit (xUDT type, data = u128 amount).
const sporeT = ccc.Script.from({ codeHash: "0x" + "5b".repeat(32), hashType: "data1", args: "0x" + "11".repeat(32) });
const otherSporeT = ccc.Script.from({ codeHash: "0x" + "5b".repeat(32), hashType: "data1", args: "0x" + "22".repeat(32) });
const xudtT = ccc.Script.from({ codeHash: "0x" + "25".repeat(32), hashType: "type", args: "0x" + "92".repeat(32) });
const amt = (v: bigint) => { const b = Buffer.alloc(16); b.writeBigUInt64LE(v); return hx(b); };
const sporeData = "0x" + "c0ffee".repeat(10);
const title: In = { lock: L, type: sporeT, data: sporeData, ckb: 400n };
const deposit: In = { lock: L, type: xudtT, data: amt(100_000n), ckb: 240n };
const toBuyer = (c: Cell, ckb = c.ckb): Cell => ({ ...c, lock: buyerLock, ckb });

run("a: x_N moves title + tNGN deposit to buyer, identity/data kept", [title, deposit], [toBuyer(title), toBuyer(deposit, 239n)], wA(xN), 0);
run("a: CKB deposit + buyer change output", [{ lock: L }], [{ lock: buyerLock, ckb: 999n }, { lock: buyerLock, ckb: 0n }], wA(xN), 0);
run("a premature: x_{N-1} (one link short)", [title, deposit], [toBuyer(title), toBuyer(deposit)], wA(xs[1]!), 12);
run("a premature: plain SHA256(x_N) — e.g. the public payment hash of the final invoice", [title, deposit], [toBuyer(title), toBuyer(deposit)], wA(sha(xN)), 12);
run("a premature: a v1 (undomained) chain top", [title], [toBuyer(title)], wA((() => { let b = randomBytes(32); const t = b; for (let i = 0; i < 30; i++) b = sha(b); return t; })()), 12);
run("a premature: random x", [title], [toBuyer(title)], wA(randomBytes(32)), 12);
run("a substitution: title output replaced by another Spore", [title, deposit], [{ ...toBuyer(title), type: otherSporeT }, toBuyer(deposit)], wA(xN), 20);
run("a substitution: Spore content changed", [title, deposit], [{ ...toBuyer(title), data: "0x00" }, toBuyer(deposit)], wA(xN), 21);
run("a substitution: deposit amount cut (100000 -> 1)", [title, deposit], [toBuyer(title), { ...toBuyer(deposit), data: amt(1n) }], wA(xN), 21);
run("a substitution: deposit type stripped (plain CKB cell)", [title, deposit], [toBuyer(title), { ...toBuyer(deposit), type: null, data: "0x" }], wA(xN), 20);
run("a substitution: outputs swapped (deposit first)", [title, deposit], [toBuyer(deposit), toBuyer(title)], wA(xN), 20);
run("a substitution: deposit output missing", [title, deposit], [toBuyer(title)], wA(xN), 19);
run("a destination: title to a thief", [title, deposit], [{ ...title, lock: thiefLock }, toBuyer(deposit)], wA(xN), 13);
run("a destination: everything to lender", [title, deposit], [{ ...title, lock: lenderLock }, { ...deposit, lock: lenderLock }], wA(xN), 13);
run("a destination: extra output to a thief", [title, deposit], [toBuyer(title), toBuyer(deposit), { lock: thiefLock, ckb: 1n }], wA(xN), 13);
run("a fee: deposit capacity burnt (240 -> 100)", [title, deposit], [toBuyer(title), toBuyer(deposit, 100n)], wA(xN), 18);
run("a: witness too short", [title], [toBuyer(title)], hx(Buffer.concat([Buffer.from([0]), xN.subarray(0, 31)])), 11);
run("b: lender + buyer co-sign (return: title back to lender)", [title, deposit, { lock: lenderLock }, { lock: buyerLock }], [{ ...title, lock: lenderLock }, toBuyer(deposit)], hx(Buffer.from([1])), 0);
run("b: empty witness = co-sign", [{ lock: L }, { lock: lenderLock }, { lock: buyerLock }], [{ lock: thiefLock }], null, 0);
run("b premature: lender alone", [title, { lock: lenderLock }], [{ ...title, lock: lenderLock }], hx(Buffer.from([1])), 14);
run("b premature: buyer alone", [title, { lock: buyerLock }], [toBuyer(title)], hx(Buffer.from([1])), 14);
const T = ccc.numFrom("0x8000000000000000") | 1000n; // relative, block-number based, 1000 blocks
const Lt = titloLock(x0, 30, T);
run("c: lender after timeout (since == timeout)", [{ lock: Lt, since: T }, { lock: lenderLock }], [{ lock: lenderLock }], hx(Buffer.from([2])), 0);
run("c premature: since below timeout", [{ lock: Lt, since: T - 1n }, { lock: lenderLock }], [{ lock: lenderLock }], hx(Buffer.from([2])), 15);
run("c premature: since 0", [{ lock: Lt }, { lock: lenderLock }], [{ lock: lenderLock }], hx(Buffer.from([2])), 15);
run("c: no lender input", [{ lock: Lt, since: T }], [{ lock: thiefLock }], hx(Buffer.from([2])), 14);
run("c: no timeout configured", [{ lock: L, since: T }, { lock: lenderLock }], [{ lock: lenderLock }], hx(Buffer.from([2])), 16);
for (const n of [365, 2000]) { const c = chain(n); const l = titloLock(c.x0, n); run(`a: cycles at N=${n}`, [{ ...title, lock: l }, { ...deposit, lock: l }], [toBuyer(title), toBuyer(deposit)], wA(c.xN), 0); }
console.log("code_hash (data2):", codeHash, "binary bytes:", bin.length);
