/**
 * Phase 8: run contracts/titlo-lock in ckb-debugger over mock transactions (all unlock paths + tamper cases),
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

function chain(n: number) { const xs = [randomBytes(32)]; for (let i = 0; i < n; i++) xs.push(sha(xs[xs.length - 1]!)); return { xN: xs[0]!, x0: xs[n]! }; }
const other = (tag: number) => ccc.Script.from({ codeHash: "0x" + tag.toString(16).padStart(2, "0").repeat(32), hashType: "type", args: "0x" + "ab".repeat(20) });
const buyerLock = other(1), lenderLock = other(2), thiefLock = other(3);

function titloLock(x0: Buffer, n: number, timeout = 0n) {
  return ccc.Script.from({ codeHash, hashType: "data2", args: hx(Buffer.concat([x0, u64(BigInt(n)), Buffer.from(buyerLock.hash().slice(2), "hex"), Buffer.from(lenderLock.hash().slice(2), "hex"), u64(timeout)])) });
}
const scriptJson = (s: ccc.Script) => ({ code_hash: s.codeHash, hash_type: s.hashType, args: s.args });
let seq = 0;
const op = () => ({ tx_hash: "0x" + (++seq).toString(16).padStart(64, "0"), index: "0x0" });

type In = { lock: ccc.Script; since?: bigint };
function run(name: string, ins: In[], outs: ccc.Script[], witnessLock: string | null, expect: number, outCkb = 900n) {
  const inputs = ins.map((i) => ({ previous_output: op(), since: "0x" + (i.since ?? 0n).toString(16) }));
  const depOp = op();
  const mock = {
    mock_info: {
      inputs: ins.map((i, k) => ({ input: inputs[k], output: { capacity: "0x" + (1000n * 10n ** 8n).toString(16), lock: scriptJson(i.lock), type: null }, data: "0x", header: null })),
      cell_deps: [{ cell_dep: { out_point: depOp, dep_type: "code" }, output: { capacity: "0x" + (1000n * 10n ** 8n).toString(16), lock: scriptJson(lenderLock), type: null }, data: hx(bin), header: null }],
      header_deps: [],
    },
    tx: {
      version: "0x0", cell_deps: [{ out_point: depOp, dep_type: "code" }], header_deps: [], inputs,
      outputs: outs.map((l) => ({ capacity: "0x" + (outCkb * 10n ** 8n).toString(16), lock: scriptJson(l), type: null })),
      outputs_data: outs.map(() => "0x"),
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

const { xN, x0 } = chain(30);
const L = titloLock(x0, 30);
const wA = (x: Buffer) => hx(Buffer.concat([Buffer.from([0]), x]));
run("a: x_N releases title+deposit to buyer (N=30)", [{ lock: L }, { lock: L }], [buyerLock, buyerLock], wA(xN), 0, 1000n);
run("a: x_N, change also to buyer", [{ lock: L }], [buyerLock, buyerLock, buyerLock], wA(xN), 0, 333n);
run("a tamper: x_{N-1} (one link short)", [{ lock: L }], [buyerLock], wA(sha(xN)), 12);
run("a tamper: random x", [{ lock: L }], [buyerLock], wA(randomBytes(32)), 12);
run("a tamper: an output to someone else", [{ lock: L }], [buyerLock, thiefLock], wA(xN), 13);
run("a tamper: all outputs to lender", [{ lock: L }], [lenderLock], wA(xN), 13);
run("a: 1000 CKB in, 999 CKB out (fee = 1 CKB cap)", [{ lock: L }], [buyerLock], wA(xN), 0, 999n);
run("a tamper: deposit burnt as fee (1000 in, 500 out)", [{ lock: L }], [buyerLock], wA(xN), 18, 500n);
run("a tamper: witness too short", [{ lock: L }], [buyerLock], hx(Buffer.concat([Buffer.from([0]), xN.subarray(0, 31)])), 11);
run("b: lender + buyer co-sign", [{ lock: L }, { lock: lenderLock }, { lock: buyerLock }], [lenderLock], hx(Buffer.from([1])), 0);
run("b: empty witness = co-sign", [{ lock: L }, { lock: lenderLock }, { lock: buyerLock }], [thiefLock], null, 0);
run("b tamper: lender only", [{ lock: L }, { lock: lenderLock }], [lenderLock], hx(Buffer.from([1])), 14);
const T = ccc.numFrom("0x8000000000000000") | 1000n; // relative, block-number based, 1000 blocks
const Lt = titloLock(x0, 30, T);
run("c: lender after timeout (since == timeout)", [{ lock: Lt, since: T }, { lock: lenderLock }], [lenderLock], hx(Buffer.from([2])), 0);
run("c tamper: since below timeout", [{ lock: Lt, since: T - 1n }, { lock: lenderLock }], [lenderLock], hx(Buffer.from([2])), 15);
run("c tamper: no lender input", [{ lock: Lt, since: T }], [thiefLock], hx(Buffer.from([2])), 14);
run("c tamper: no timeout configured", [{ lock: L, since: T }, { lock: lenderLock }], [lenderLock], hx(Buffer.from([2])), 16);
for (const n of [365, 2000]) { const c = chain(n); run(`a: cycles at N=${n}`, [{ lock: titloLock(c.x0, n) }], [buyerLock], wA(c.xN), 0, 1000n); }
console.log("code_hash (data2):", codeHash, "binary bytes:", bin.length);
