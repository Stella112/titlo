// Is this lender on Titlo's register? Read from a public CKB node by this browser, not from the Titlo server.
import type { Approval } from "@titlo/ckb";
export type LenderState = { state: "approved"; approval: Approval } | { state: "not"; reason: string } | { state: "unknown" };
const seen = new Map<string, { at: number; r: LenderState }>();
export async function lenderState(lenderKey: string, nodeKey?: string): Promise<LenderState> {
  const k = `${lenderKey}|${nodeKey ?? ""}`, old = seen.get(k);
  if (old && Date.now() - old.at < 600_000) return old.r;
  try {
    const [{ ccc }, { checkLender }] = await Promise.all([import("@ckb-ccc/core"), import("@titlo/ckb")]);
    const c = await Promise.race([checkLender(new ccc.ClientPublicTestnet(), lenderKey, nodeKey), new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 15_000))]);
    const r: LenderState = c.approved ? { state: "approved", approval: c.approval } : { state: "not", reason: c.reason };
    seen.set(k, { at: Date.now(), r });
    return r;
  } catch { return { state: "unknown" }; }
}
