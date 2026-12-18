/** Offline: encrypted backup and restore (passphrase path). Run: npx tsx scripts/backup-test.ts */
const mem = new Map<string, string>();
const ls = new Proxy({ getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as Record<string, unknown>,
  { ownKeys: () => [...mem.keys()], getOwnPropertyDescriptor: (_t, k) => (mem.has(String(k)) ? { enumerable: true, configurable: true, value: mem.get(String(k)) } : undefined) });
Object.defineProperty(globalThis, "localStorage", { value: ls, configurable: true });
const { createKeys, unlockKeys } = await import("../lib/keystore");
const { makeBackup, readBackup, restoreBackup } = await import("../lib/backup");
let fail = 0;
const check = (l: string, ok: boolean) => { if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"} ${l}`); };
const err = async (f: () => unknown) => { try { await f(); return ""; } catch (e) { return (e as Error).message; } };

const c = await createKeys("correct horse");
if (c === "passphrase-needed") throw new Error("no keys");
const id = "0x" + "ab".repeat(32);
mem.set(`titlo:token:${id}`, "secret-token"); mem.set(`titlo:receipts:${id}`, '[{"j":3}]'); mem.set("titlo:lang", "yo"); mem.set("other-app", "x");
const old = { agreement_id: id, channels: [{ channel_id: "0x" + "11".repeat(32), outpoint: "0x" + "22".repeat(36), settlement_key: "0x" + "33".repeat(32), currency: "tNGN" as const }] };
const file = await makeBackup(c.keys, old);
check("the file shows no token, receipt or key", !/secret-token|"j":3/.test(file) && !file.includes(Buffer.from(c.keys.fiber).toString("hex")));
const want = [...mem];
mem.clear();
check("a wrong passphrase restores nothing", (await err(() => restoreBackup(readBackup(file), "wrong horse"))).startsWith("Wrong passphrase") && mem.size === 0);
const b = JSON.parse(file); b.ct = b.ct.slice(0, -8) + "AAAAAAA=";
check("a changed file restores nothing", !!(await err(() => restoreBackup(b, "correct horse"))) && mem.size === 0);
const { ids, old: oldBack } = await restoreBackup(readBackup(file), "correct horse");
const back = await unlockKeys("correct horse");
check("restore brings back the same key, token and receipts", ids[0] === id && Buffer.from(back.fiber).equals(Buffer.from(c.keys.fiber)) && want.filter(([k]) => /token|receipts|node-keys/.test(k)).every(([k, v]) => mem.get(k) === v) && !mem.has("other-app"));
check("the old channel key comes back and is never stored in the open", oldBack?.channels[0]?.settlement_key === old.channels[0]!.settlement_key && !file.includes("33".repeat(32)) && ![...mem.values()].some((v) => v.includes("33".repeat(32))) && mem.has("titlo:backup-file"));
mem.clear(); await createKeys("another phone"); const kept = mem.get("titlo:node-keys:v1");
check("it never replaces a different key already on the phone", (await err(() => restoreBackup(readBackup(file), "correct horse"))).includes("different payment key") && mem.get("titlo:node-keys:v1") === kept);
check("other files are refused", (await err(() => readBackup("{}"))).includes("not a Titlo backup") && (await err(() => readBackup("hello"))).includes("not a Titlo backup"));
console.log(fail ? "BACKUP: FAIL" : "BACKUP: PASS");
process.exit(fail ? 1 : 0);

export {};
