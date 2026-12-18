// Who is signed in on this browser. The passkey stays in JoyID; only the public address is remembered here.
import type { ccc as C } from "@ckb-ccc/core";
import { api, buyerToken, saveBuyerToken } from "./api";
import { joySigner } from "./joyid";

const KEY = "titlo:wallet", EVENT = "titlo-wallet";
let ready: Promise<C.Signer> | null = null;
/** Load the wallet code ahead of the tap: phones open a popup only right after one. */
export const warmWallet = () => (ready ??= joySigner().catch((e) => { ready = null; throw e; }));
export const savedAddress = () => (typeof window === "undefined" ? null : localStorage.getItem(KEY));
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-5)}`;
export function onWallet(f: () => void) { addEventListener(EVENT, f); addEventListener("storage", f); return () => { removeEventListener(EVENT, f); removeEventListener("storage", f); }; }

/** Opens JoyID if needed. Passkeys need a page without cross-origin isolation, so not the payment page. */
export async function signIn(): Promise<C.Signer> {
  const s = await warmWallet();
  await s.connect();
  localStorage.setItem(KEY, await s.getRecommendedAddress());
  dispatchEvent(new Event(EVENT));
  return s;
}
export async function signOut() {
  try { await (await warmWallet()).disconnect(); } catch { /* already gone */ }
  ready = null; localStorage.removeItem(KEY); dispatchEvent(new Event(EVENT));
}
/** One signature proves the passkey; the server then returns keys for the agreements it accepted. */
export async function findMine(): Promise<number> {
  const s = await signIn(), { message } = await api<{ message: string }>("POST", "/sign-in/message"), g = await s.signMessage(message);
  const r = await api<{ agreements: { id: string; buyer_token: string }[] }>("POST", "/sign-in", { body: { message, signature: g.signature, identity: g.identity, sign_type: g.signType } });
  for (const a of r.agreements) if (!buyerToken(a.id)) saveBuyerToken(a.id, a.buyer_token);
  return r.agreements.length;
}
export const localAgreements = () => Object.keys(localStorage).map((k) => /^titlo:token:(0x[0-9a-f]{64})$/.exec(k)?.[1]).filter((x): x is string => !!x);
/** JoyID's own errors are short codes; say what to do instead. */
export function walletError(e: unknown): string {
  const m = (e as Error)?.message || String(e);
  if (/popup/i.test(m) && /block|not support/i.test(m)) return "Your browser blocked the JoyID window. Allow pop-ups for this site and tap again.";
  if (/clos|cancel|reject|denied|abort/i.test(m)) return "JoyID was closed before it finished. Tap to try again.";
  return m;
}
