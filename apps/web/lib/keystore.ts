// Browser node keys (Fiber identity key + CKB key), encrypted at rest.
// Primary: WebAuthn PRF (passkey-derived secret). Fallback: passphrase (PBKDF2). build spec §4.3.
const STORE = "titlo:node-keys:v1";
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));

export interface NodeKeys { fiber: Uint8Array; ckb: Uint8Array }
interface Stored { method: "prf" | "passphrase"; credId?: string; salt: string; iv: string; ct: string; createdAt: string }

export function hasStoredKeys() { return typeof localStorage !== "undefined" && !!localStorage.getItem(STORE); }
export function storedMethod(): "prf" | "passphrase" | null {
  const s = localStorage.getItem(STORE);
  return s ? (JSON.parse(s) as Stored).method : null;
}

async function aesFromSecret(secret: Uint8Array, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: enc.encode("titlo-node-keys-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function aesFromPassphrase(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 310_000 }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function prfEval(credId: Uint8Array | null, salt: Uint8Array): Promise<{ credId: Uint8Array; secret: Uint8Array } | null> {
  if (!window.PublicKeyCredential) return null;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  let id = credId;
  if (!id) {
    const created = (await navigator.credentials.create({
      publicKey: {
        rp: { name: "Titlo (testnet)" },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "titlo-buyer-node", displayName: "Titlo buyer node key" },
        challenge, pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!created) return null;
    const ext = created.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
    if (!ext.prf?.enabled) return null;
    id = new Uint8Array(created.rawId);
    if (ext.prf.results?.first) return { credId: id, secret: new Uint8Array(ext.prf.results.first) };
  }
  const got = (await navigator.credentials.get({
    publicKey: { challenge, allowCredentials: [{ type: "public-key", id: id as BufferSource }], userVerification: "required", extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs },
  })) as PublicKeyCredential | null;
  const first = (got?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } })?.prf?.results?.first;
  return first ? { credId: id, secret: new Uint8Array(first) } : null;
}

/** Create new keys and encrypt them. Tries passkey PRF; returns method "passphrase-needed" if PRF is unavailable. */
export async function createKeys(passphrase?: string): Promise<{ keys: NodeKeys; method: "prf" | "passphrase" } | "passphrase-needed"> {
  const keys = { fiber: crypto.getRandomValues(new Uint8Array(32)), ckb: crypto.getRandomValues(new Uint8Array(32)) };
  const salt = crypto.getRandomValues(new Uint8Array(32));
  let aes: CryptoKey, method: "prf" | "passphrase", credId: string | undefined;
  if (passphrase) {
    aes = await aesFromPassphrase(passphrase, salt); method = "passphrase";
  } else {
    let r: Awaited<ReturnType<typeof prfEval>> = null;
    try { r = await prfEval(null, salt); } catch (e) { console.warn("WebAuthn PRF unavailable:", e); }
    if (!r) { console.warn("WebAuthn PRF not supported on this device -> passphrase fallback"); return "passphrase-needed"; }
    aes = await aesFromSecret(r.secret, salt); method = "prf"; credId = b64(r.credId);
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = enc.encode(JSON.stringify({ fiber: hex(keys.fiber), ckb: hex(keys.ckb) }));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, pt);
  const s: Stored = { method, credId, salt: b64(salt), iv: b64(iv), ct: b64(ct), createdAt: new Date().toISOString() };
  localStorage.setItem(STORE, JSON.stringify(s));
  return { keys, method };
}

export async function unlockKeys(passphrase?: string): Promise<NodeKeys> {
  const s = JSON.parse(localStorage.getItem(STORE)!) as Stored;
  const salt = unb64(s.salt);
  let aes: CryptoKey;
  if (s.method === "prf") {
    const r = await prfEval(unb64(s.credId!), salt);
    if (!r) throw new Error("passkey did not return a PRF secret");
    aes = await aesFromSecret(r.secret, salt);
  } else {
    if (!passphrase) throw new Error("passphrase required");
    aes = await aesFromPassphrase(passphrase, salt);
  }
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) as BufferSource }, aes, unb64(s.ct) as BufferSource);
  const j = JSON.parse(new TextDecoder().decode(pt));
  return { fiber: unhex(j.fiber), ckb: unhex(j.ckb) };
}

/** Encrypted backup blob (same ciphertext as stored; restore needs the same passkey or passphrase). */
export function exportEncryptedBackup(): string | null { return localStorage.getItem(STORE); }
