import { CoreError } from "@titlo/core";
import { FiberRpcError } from "@titlo/fiber";

export type ApiErrorCode =
  | "invalid_input" | "not_found" | "not_authorised" | "invoice_exists" | "hold_expired"
  | "hold_pending" | "limit_exceeded" | "chain_exhausted" | "hash_mismatch" | "fiber_error" | "ai_unavailable"
  | "payment_required" | "audit_failed" | "hash_mismatch_input";

const HTTP: Record<ApiErrorCode, number> = {
  invalid_input: 400, not_found: 404, not_authorised: 401, invoice_exists: 409, hold_expired: 409,
  hold_pending: 409, limit_exceeded: 422, chain_exhausted: 409, hash_mismatch: 500, fiber_error: 502, ai_unavailable: 503,
  payment_required: 402, audit_failed: 422, hash_mismatch_input: 400,
};

export class ApiError extends Error {
  constructor(public readonly code: ApiErrorCode, message: string, public readonly details?: unknown) {
    super(message);
  }
  get status() { return HTTP[this.code]; }
}

/** Map any thrown error to the §6.8 envelope { error: { code, message, details } }. */
export function toEnvelope(e: unknown): { status: number; body: { error: { code: string; message: string; details?: unknown } } } {
  // 402 also carries the invoice at the top level, where payment clients look for it (C40).
  if (e instanceof ApiError && e.code === "payment_required") return { status: 402, body: { ...(e.details as object), error: { code: e.code, message: e.message } } };
  if (e instanceof ApiError) return { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details } } };
  if (e instanceof CoreError) {
    const code = e.code as ApiErrorCode;
    return { status: HTTP[code] ?? 400, body: { error: { code, message: e.message, details: e.details } } };
  }
  if (e instanceof FiberRpcError) {
    const code: ApiErrorCode = /invoice already exists/i.test(e.rpcMessage) ? "invoice_exists" : "fiber_error";
    return { status: HTTP[code], body: { error: { code, message: e.message, details: { method: e.method } } } };
  }
  return { status: 500, body: { error: { code: "internal", message: "internal error" } } };
}
