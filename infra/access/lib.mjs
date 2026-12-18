import { Biscuit, KeyPair, PrivateKey, SignatureAlgorithm } from "@biscuit-auth/biscuit-wasm";
export const newKey = () => { const k = new KeyPair(SignatureAlgorithm.Ed25519); return { priv: k.getPrivateKey().toString(), pub: k.getPublicKey().toString() }; };
export const pubOf = (priv) => KeyPair.fromPrivateKey(PrivateKey.fromString(priv)).getPublicKey().toString();
/** rights: Biscuit facts as listed in Fiber v0.10.1 crates/fiber-lib/src/rpc/biscuit.rs */
export function token(priv, rights, ttlSec) {
  const b = Biscuit.builder();
  b.addCode(rights + (ttlSec ? ` check if time($t), $t < ${new Date(Date.now() + ttlSec * 1000).toISOString().slice(0, 19)}Z;` : ""));
  return b.build(PrivateKey.fromString(priv)).toBase64();
}
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(buf) {
  let n = BigInt("0x" + Buffer.from(buf).toString("hex")), s = "";
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const x of buf) { if (x) break; s = "1" + s; }
  return s;
}
