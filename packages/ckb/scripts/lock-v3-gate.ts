/**
 * Corrections C4 and C29 on CKB testnet. Deploys titlo-lock v3 once, then runs both ways to the buyer with real cells:
 *   present: final receipt + lender signature;   silent: start -> challenge -> start -> too early -> finish.
 * Uses its own lender and buyer test wallets, so it does not compete with the API for the lender wallet's cells.
 * Usage: lock-v3-gate.ts deploy | present | silent
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { linkAt, type Hex32 } from "@titlo/core";
import { ccc, testnetClient, EXPLORER, mintTitle, titloLockScript, titloLockV3Args, buildComplete, buildStart, buildFinish, buildChallenge, titleState, waitCommitted, type LockDeployment } from "../src/index";

const FILE = process.env.TITLO_LOCK_V3_DEPLOYMENT ?? "/opt/titlo/data/titlo-lock-v3-deployment.json";
const bin = readFileSync(new URL("../assets/titlo-lock-v3.bin", import.meta.url));
const client = testnetClient(), CKB = 100_000_000n, WINDOW = 5n, what = process.argv[2];
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
let fail = 0;
const check = (l: string, ok: boolean, x = "") => { if (!ok) fail++; log(`${ok ? "PASS" : "FAIL"} ${l} ${x}`); };
const wallet = (f: string) => { if (!existsSync(f)) writeFileSync(f, "0x" + randomBytes(32).toString("hex"), { mode: 0o600 }); return new ccc.SignerCkbPrivateKey(client, readFileSync(f, "utf8").trim()); };
const keys = (w: string) => [wallet(`/opt/titlo/secrets/test-lock3-${w}-lender.key`), wallet(`/opt/titlo/secrets/test-lock3-${w}-buyer.key`)] as const;

if (what === "deploy") {
  const have = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) as LockDeployment : null;
  const deployed = have?.codeHash === ccc.hashCkb(bin);
  const lender = new ccc.SignerCkbPrivateKey(client, process.env.CKB_LENDER_PRIVKEY!);
  const own = (await lender.getRecommendedAddressObj()).script;
  const outs: { lock: ccc.Script; capacity?: bigint }[] = deployed ? [] : [{ lock: own }];
  for (const w of ["present", "silent"]) for (const [i, s] of keys(w).entries()) outs.push({ lock: (await s.getRecommendedAddressObj()).script, capacity: (i ? 300n : 2_500n) * CKB });
  const tx = ccc.Transaction.from({ outputs: outs, outputsData: outs.map((_, i) => (i === 0 && !deployed ? ccc.hexFrom(bin) : "0x")) });
  await tx.completeInputsByCapacity(lender); await tx.completeFeeBy(lender);
  const h = await lender.sendTransaction(tx); await waitCommitted(client, h, 300_000);
  if (!deployed) writeFileSync(FILE, JSON.stringify({ txHash: h, index: 0, codeHash: ccc.hashCkb(bin), hashType: "data2" }, null, 2));
  log("lock v3 and test wallets", EXPLORER + h); process.exit(0);
}

const deployment = JSON.parse(readFileSync(FILE, "utf8")) as LockDeployment;
const [lender, buyer] = keys(what!);
const L = (await lender.getRecommendedAddressObj()).script, B = (await buyer.getRecommendedAddressObj()).script;
const id = ccc.hexFrom(randomBytes(32)) as Hex32, seed = ccc.hexFrom(randomBytes(32)) as Hex32, N = 3;
const x = (i: number) => linkAt(seed, id, N, i, 2);
const lock = titloLockScript(deployment, titloLockV3Args({ x0: await x(0), n: N, buyerLockHash: B.hash(), lenderLockHash: L.hash(), windowBlocks: WINDOW }));
const m = await mintTitle(lender, { lock, depositShannons: 160n * CKB, content: { titlo: "title", v: 1, network: "testnet", test: `lock v3, ${what}` } });
log("minted", EXPLORER + m.txHash);
let g = { deployment, sporeId: m.sporeId, depositOutPoint: m.depositOutPoint };
const send = async (s: ccc.Signer, tx: ccc.Transaction) => { const h = await s.sendTransaction(tx); await waitCommitted(client, h, 300_000); return h; };
/** The network must refuse it, with this exit code from the lock. */
const refused = async (l: string, code: number, f: () => Promise<unknown>) => { let e = ""; try { await f(); } catch (x) { e = (x as Error).message; } check(`refused: ${l}`, new RegExp(`error code ${code}\\b`).test(e), e ? /error code -?\d+[^,)]*/.exec(e)?.[0] ?? e.slice(0, 160) : "it was ACCEPTED"); };

if (what === "present") {
  await refused("receipt for day 2 of 3, signed by the lender", 12, async () => lender.sendTransaction(await buildComplete(lender, g, { link: await x(2), to: B })));
  await refused("title and deposit sent to the lender", 13, async () => lender.sendTransaction(await buildComplete(lender, g, { link: await x(3), to: L })));
  await refused("final receipt without the lender's signature", 14, async () => { const t = await buildComplete(buyer, g, { link: await x(3), to: B }); return buyer.sendTransaction(t); });
  const h = await send(lender, await buildComplete(lender, g, { link: await x(3), to: B }));
  check("final receipt + lender signature: title and deposit to the buyer", (await titleState(client, deployment, m.sporeId, B.hash())).state === "buyer", EXPLORER + h);
} else {
  await refused("start without the final receipt", 12, async () => buyer.sendTransaction(await buildStart(buyer, g, await x(2))));
  await refused("start signed by the lender instead of the buyer", 14, async () => lender.sendTransaction(await buildStart(lender, g, await x(3))));
  let h = await send(buyer, await buildStart(buyer, g, await x(3)));
  let s = await titleState(client, deployment, m.sporeId, B.hash());
  check("buyer starts the release without the lender", s.state === "pending", `${EXPLORER}${h} blocks left ${s.blocksLeft}`);
  g = { ...g, depositOutPoint: s.depositOutPoint! };
  await refused("a challenge that admits all 3 days are paid", 23, async () => lender.sendTransaction(await buildChallenge(lender, g, 3, ccc.hexFrom(randomBytes(32)))));
  h = await send(lender, await buildChallenge(lender, g, 2, ccc.hexFrom(randomBytes(32))));
  s = await titleState(client, deployment, m.sporeId, B.hash());
  check("lender's challenge publishes a record of 2 of 3 days; the title stays locked", s.state === "held", EXPLORER + h);
  g = { ...g, depositOutPoint: { txHash: h as ccc.Hex, index: 1 } };
  h = await send(buyer, await buildStart(buyer, g, await x(3)));
  s = await titleState(client, deployment, m.sporeId, B.hash()); g = { ...g, depositOutPoint: s.depositOutPoint! };
  let early = ""; try { await client.sendTransaction(await buildFinish(client, g, B)); } catch (e) { early = (e as Error).message; }
  check("refused: finishing before the window ends", /immature|Since|-301/i.test(early), early.slice(0, 120));
  while ((await titleState(client, deployment, m.sporeId, B.hash())).blocksLeft! > 0) await new Promise((r) => setTimeout(r, 3000));
  const f = await buildFinish(client, g, B); h = await client.sendTransaction(f); await waitCommitted(client, h, 300_000);
  check("after the window: title and deposit to the buyer, no lender, no signature", (await titleState(client, deployment, m.sporeId, B.hash())).state === "buyer", EXPLORER + h);
}
console.log(fail ? `LOCK V3 ${what}: FAIL (${fail})` : `LOCK V3 ${what}: PASS`); process.exit(fail ? 1 : 0);
