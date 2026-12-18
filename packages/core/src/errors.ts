/** Error codes shared with the REST API error envelope (build spec §6.8). */
export type CoreErrorCode =
  | "invalid_input"
  | "invoice_exists"
  | "limit_exceeded"
  | "chain_exhausted"
  | "hash_mismatch";

export class CoreError extends Error {
  constructor(
    public readonly code: CoreErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CoreError";
  }
}
