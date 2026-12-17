import { CoreError } from "@titlo/core";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

export interface Config {
  port: number;
  host: string;
  lenderRpcUrl: string;
  dataFile: string;
  storeKey: Buffer;
  bearerLender: string;
  bearerBuyer: string;
  pollMs: number;
  ckbLenderPrivkey: string;
  hubPubkey: string;
  hubPeerId: string;
  hubWssAddr: string;
}

export function loadConfig(): Config {
  const key = req("LENDER_STORE_KEY");
  if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new CoreError("invalid_input", "LENDER_STORE_KEY must be 32 bytes hex");
  return {
    port: Number(process.env.API_PORT ?? 8840),
    host: process.env.API_HOST ?? "127.0.0.1",
    lenderRpcUrl: process.env.LENDER_RPC_URL ?? "http://127.0.0.1:8237",
    dataFile: process.env.API_DATA_FILE ?? "/opt/titlo/data/api-store.json",
    storeKey: Buffer.from(key, "hex"),
    bearerLender: req("API_BEARER_LENDER"),
    bearerBuyer: req("API_BEARER_BUYER"),
    pollMs: Number(process.env.API_POLL_MS ?? 2000),
    ckbLenderPrivkey: req("CKB_LENDER_PRIVKEY"),
    hubPubkey: process.env.HUB_PUBKEY ?? "",
    hubPeerId: process.env.HUB_PEER_ID ?? "",
    hubWssAddr: process.env.HUB_WSS_ADDR ?? "",
  };
}
