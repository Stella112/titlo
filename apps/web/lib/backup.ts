// Encrypted backup of the node key, receipts and agreement links. Restoring needs the same passkey or passphrase.
// Channel state is left out on purpose: broadcasting an old state can be penalised (docs/product.md).
import type { NodeKeys } from "./keystore";
const KEYS = "titlo:node-keys:v1";
const KEEP = /^titlo:(token|receipts|held|bike|demo-lender|demo)(:|$)/;
const b64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aes(k: NodeKeys, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", k.fiber as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: new TextEncoder().encode("titlo-backup") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function makeBackup(k: NodeKeys): Promise<string> {
  const data = Object.fromEntries(Object.keys(localStorage).filter((x) => KEEP.test(x)).map((x) => [x, localStorage.getItem(x)!]));
  const salt = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(k, salt), new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ titlo_backup: 1, created_at: new Date().toISOString(), keys: JSON.parse(localStorage.getItem(KEYS)!), salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) });
}
export interface Backup { titlo_backup: 1; created_at: string; keys: { method: "prf" | "passphrase"; ct: string }; salt: string; iv: string; ct: string }
export function readBackup(text: string): Backup {
  let b: Backup;
  try { b = JSON.parse(text); } catch { throw new Error("This is not a Titlo backup file."); }
  if (b?.titlo_backup !== 1 || !b.keys?.ct || !b.ct) throw new Error("This is not a Titlo backup file.");
  return b;
}
/** Returns the ids of the restored agreements. Changes nothing on this phone unless the backup opens. */
export async function restoreBackup(b: Backup, passphrase?: string): Promise<string[]> {
  const before = localStorage.getItem(KEYS);
  if (before && (JSON.parse(before) as { ct: string }).ct !== b.keys.ct) throw new Error("This phone already has a different payment key. Restoring would replace it, so it was stopped. Use another browser or phone.");
  const { unlockKeys } = await import("./keystore");
  localStorage.setItem(KEYS, JSON.stringify(b.keys));
  let data: Record<string, string>;
  try {
    const k = await unlockKeys(passphrase);
    data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(b.iv) as BufferSource }, await aes(k, unb64(b.salt)), unb64(b.ct) as BufferSource)));
  } catch (e) {
    if (!before) localStorage.removeItem(KEYS);
    throw new Error((e as Error).name === "OperationError" ? "Wrong passphrase, or the file was changed." : (e as Error).message);
  }
  for (const [k, v] of Object.entries(data)) if (KEEP.test(k) && typeof v === "string") localStorage.setItem(k, v);
  return Object.keys(data).filter((k) => k.startsWith("titlo:token:")).map((k) => k.slice(12));
}
