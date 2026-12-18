/**
 * Typed client for the Fiber v0.10.1 JSON-RPC (crates/fiber-lib/src/rpc/README.md @ v0.10.1).
 * Only methods/fields verified in docs/build-log.md (Phase 0) are exposed. u64/u128 values are 0x-hex strings.
 */
export type Hex = `0x${string}`;

export interface Script { code_hash: Hex; hash_type: string; args: Hex }

export interface NodeInfo {
  version: string;
  pubkey: string;
  node_name?: string | null;
  addresses: string[];
  chain_hash: Hex;
  default_funding_lock_script: Script;
  peers_count: Hex;
  channel_count: Hex;
}

export type InvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

export interface CkbInvoice {
  currency: "Fibb" | "Fibt" | "Fibd";
  amount?: Hex | null;
  signature?: string | null;
  data: { timestamp: Hex; payment_hash: Hex; attrs: Record<string, unknown>[] };
}

export interface NewInvoiceParams {
  amount: Hex;
  currency: "Fibt";
  description?: string;
  payment_preimage?: Hex;
  payment_hash?: Hex;
  expiry?: Hex;
  final_expiry_delta?: Hex;
  udt_type_script?: Script;
  hash_algorithm: "sha256";
}

export interface SendPaymentParams {
  target_pubkey?: string;
  amount?: Hex;
  payment_hash?: Hex;
  invoice?: string;
  timeout?: Hex;
  max_fee_amount?: Hex;
  keysend?: boolean;
  custom_records?: Record<Hex, Hex>;
  udt_type_script?: Script;
  final_tlc_expiry_delta?: Hex;
  tlc_expiry_limit?: Hex;
  dry_run?: boolean;
}

export interface PaymentResult {
  payment_hash: Hex;
  payment_preimage?: Hex | null;
  status: PaymentStatus;
  created_at: Hex;
  last_updated_at: Hex;
  failed_error?: string | null;
  fee: Hex;
  custom_records?: Record<Hex, Hex> | null;
}

export interface Channel {
  channel_id: Hex;
  pubkey: string;
  state: { state_name: string; state_flags?: string } | string;
  local_balance: Hex;
  remote_balance: Hex;
  offered_tlc_balance: Hex;
  received_tlc_balance: Hex;
  pending_tlcs: { id: Hex; amount: Hex; payment_hash: Hex; expiry: Hex; status: unknown }[];
  channel_outpoint?: Hex | null;
  funding_udt_type_script?: Script | null;
  enabled?: boolean;
  shutdown_transaction_hash?: Hex | null;
}

export class FiberRpcError extends Error {
  constructor(public readonly method: string, public readonly rpcMessage: string, public readonly rpcCode?: number) {
    super(`${method}: ${rpcMessage}`);
    this.name = "FiberRpcError";
  }
}

export class FiberClient {
  private id = 0;
  /** token: Biscuit access token, needed when the node has rpc.biscuit_public_key set (docs/biscuit-auth.md). */
  constructor(private readonly url: string, private readonly timeoutMs = 30_000, private readonly token?: string) {}

  async call<T>(method: string, params: unknown[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (res.status === 401 || res.status === 403) throw new FiberRpcError(method, "the node refused this access token", res.status);
    const j = (await res.json()) as { result?: T; error?: { code: number; message: string } };
    if (j.error) throw new FiberRpcError(method, j.error.message, j.error.code);
    return j.result as T;
  }

  nodeInfo() { return this.call<NodeInfo>("node_info", []); }
  newInvoice(p: NewInvoiceParams) { return this.call<{ invoice_address: string; invoice: CkbInvoice }>("new_invoice", [p]); }
  getInvoice(payment_hash: Hex) { return this.call<{ invoice_address: string; invoice: CkbInvoice; status: InvoiceStatus }>("get_invoice", [{ payment_hash }]); }
  cancelInvoice(payment_hash: Hex) { return this.call<{ invoice_address: string; invoice: CkbInvoice; status: InvoiceStatus }>("cancel_invoice", [{ payment_hash }]); }
  settleInvoice(payment_hash: Hex, payment_preimage: Hex) { return this.call<Record<string, never>>("settle_invoice", [{ payment_hash, payment_preimage }]); }
  sendPayment(p: SendPaymentParams) { return this.call<PaymentResult>("send_payment", [p]); }
  getPayment(payment_hash: Hex) { return this.call<PaymentResult>("get_payment", [{ payment_hash }]); }
  /** Force close: the node publishes its own latest state. close_script and fee_rate are ignored by fnn when force is true. */
  forceClose(channel_id: Hex) { return this.call<null>("shutdown_channel", [{ channel_id, force: true }]); }
  listChannels(p: { pubkey?: string; include_closed?: boolean } = {}) { return this.call<{ channels: Channel[] }>("list_channels", [p]); }
}

export const channelStateName = (s: Channel["state"]) => (typeof s === "string" ? s : s.state_name);
