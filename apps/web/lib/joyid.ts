// The buyer's JoyID wallet. Popups only work on pages without cross-origin isolation (not on /a/:id/pay).
import type { ccc as C } from "@ckb-ccc/core";
export async function joySigner(): Promise<C.Signer> {
  const { ccc } = await import("@ckb-ccc/core");
  const client = new ccc.ClientPublicTestnet();
  // Local development only (removed from production builds): a throwaway key stands in for the passkey.
  if (process.env.NODE_ENV === "development") {
    const k = localStorage.getItem("titlo:dev-signer");
    if (k) return new ccc.SignerCkbPrivateKey(client, k);
  }
  const { JoyId } = await import("@ckb-ccc/joy-id");
  return new JoyId.CkbSigner(client, "Titlo (testnet)", `${location.origin}/icon.svg`);
}
