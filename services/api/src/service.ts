import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  maskLink, nonceTag, accessUntil, applyCredit, applyPaid, chainInvoiceParams, chainRoot, holdInvoiceParams, linkAt, markIssued, minUnits, newChainState,
  planHold, planInvoice, priceFor, reconcile, sha256, sha256Bytes, toHex32, bytesToHex, type Hex32, type InvoicePlan, type LedgerEntry,
  MAX_FINAL_EXPIRY_DELTA_MS, MIN_FINAL_EXPIRY_DELTA_MS, TERMS_VERSION,
} from "@titlo/core";
import { FiberClient, FiberRpcError, channelStateName, type Hex } from "@titlo/fiber";
import { buildChallenge, buildComplete, findTitleTx, signCompletion, titleState, titloLockV3Args, type SignedCompletion, closeMessage, allocate, receiptHash, signReceiptEvent, type ReceiptEvent, anchorCommitment, signCredential, acceptanceMessage, buildCoRelease, ccc, coReleaseFingerprint, mintTitle, readRecord, relativeBlocks, releaseTitle, signDayPass, signStatement, titloLockArgs, titloLockScript, type LockDeployment, verifyReceipt, VerifyError, waitCommitted, writeRecord, EXPLORER, type AgreementBody, type BodyByKind, type RecordKind } from "@titlo/ckb";
import { s6Statement, s92Refund, s9Status, verifyLink, type StatementInput } from "@titlo/core";
import { ApiError } from "./errors.js";
import { enterCode, issueCode, newPaygo, paygoKey } from "./paygo.js";
import { affordability, type Topic } from "./assist.js";
import type { LenderKey } from "./audit.js";
import { buildPack, LANG_NAME, NOT_COVERED, PACK_NOTES, type Lang, type PackFacts } from "./rights.js";
import { checkDemoLimits, demoExpired, DEMO_TENDERS_MAX, type DemoLimits, KeyedLock } from "./demo.js";
import type { AgreementRec, AssetType, InvoiceRec, Store } from "./store.js";
import type { EventType, Webhooks } from "./webhooks.js";
import type { ContractAuditor } from "./ai.js";
import { SidePayments } from "./side.js";

const now = () => new Date().toISOString();
/** Title custody (Phase 8): deposit cell holds max(deposit, this) so it covers its own occupied capacity (153 CKB). */
const MIN_DEPOSIT_CELL = 160n * 100_000_000n;
/** docs/product.md: cooling-off window, default 7 days (below Fiber's 14-day hold limit). */
const COOLING_OFF_DAYS_DEFAULT = 7;
const DAY_MS = 86_400_000;
/** Cooling-off holds stay claimable this long after the window ends (auto-settle runs at the window end). */
const COOLING_HOLD_MARGIN_MS = 12 * 3600 * 1000;
/** Deposit cell for a token deposit: titlo-lock + xUDT type + 16-byte amount = 234 bytes occupied. */
const TOKEN_DEPOSIT_CELL = 240n * 100_000_000n;
/** Old locks only (v1, v2): lender reclaim ~30 days (259,200 blocks) after the cells were created. Lock v3 has no such path. */
const TITLE_TIMEOUT = relativeBlocks(259_200n);
/** Testing only: agreements whose lender does not sign the release, to exercise the buyer's own path. Empty in normal use. */
const SILENT = new Set((process.env.TITLO_SILENT_AGREEMENTS ?? "").toLowerCase().split(",").filter(Boolean));
/** Lock v3 challenge window (C29): minutes on testnet so it can be shown; a real deployment would use about 14 days. */
const CHALLENGE_WINDOW_BLOCKS = BigInt(process.env.TITLO_CHALLENGE_BLOCKS || 60);
const hexUtf8 = (s: string) => ("0x" + Buffer.from(s, "utf8").toString("hex")) as Hex;

/** Normal invoices: pay within 10 min. Holds: see below. */
const NORMAL_INVOICE_EXPIRY_S = 3600; // long enough for a relative or agent to pay it; a new invoice cancels the old one
/** C20: the hold is decided within 24 h at most, and the payment itself expires 72 h after it is sent, so Fiber's own
 *  force-close margin (160 min before expiry) is never reached by a decided hold. */
const HOLD_FINAL_EXPIRY_DELTA_MS = 72 * 3600 * 1000;
const MAX_FEE = 10_000_000n; // 0.1 CKB routing fee cap

export interface CreateAgreementInput {
  /** Public demo agreement (src/demo.ts). */
  demo?: boolean;
  assetType: AssetType;
  assetDescription: string;
  n: number;
  unitPrice: bigint;
  cashPrice: bigint;
  hpPrice: bigint;
  deposit: bigint;
  buyerPubkey?: string;
  buyerLockHash?: Hex32;
  currency?: "CKB" | "tNGN";
  /** Cooling-off window in days (0–7, default 7). */
  coolingOffDays?: number;
  schemeId?: string;
}

const ZERO32 = ("0x" + "00".repeat(32)) as Hex32;
/** Testnet starter funds sent once per agreement to the buyer's browser-node CKB key, so it can open its channel to the hub. */
export const NODE_FUNDING_SHANNONS = 600n * 100_000_000n;
export const GRACE_DAYS_MAX = 3;

/** Public demo scheme: its totals are open to everyone. */
export const DEMO_SCHEME = "demo-riders";
const tokenHash = (t: string) => ("0x" + createHash("sha256").update(t).digest("hex")) as Hex32;

/** The key behind a signature. JoyID sends its identity as JSON, so field order must not matter. */
function passkeyOf(identity: string, signType: string): string {
  try { const j = JSON.parse(identity) as { publicKey?: unknown; keyType?: unknown }; if (typeof j.publicKey === "string") return `${signType}:${String(j.keyType)}:${j.publicKey.toLowerCase().replace(/^0x/, "")}`; } catch { /* plain public key */ }
  return `${signType}:${identity.toLowerCase()}`;
}

/** Section 1 of the Hire-Purchase Act covers motor vehicles at any price; motorbikes count as motor vehicles here. */
const isMotor = (a: { assetType: AssetType }) => a.assetType === "car" || a.assetType === "bike";

export class TitloService {
  private lenderPubkey = "";
  /** Hub node the browser connects to over WSS (set from config). */
  hub = { pubkey: "", peerId: "", wssAddr: "", feePpm: "0x3e8", tlcExpiryDelta: "0xdbba00" };
  /**
   * Hub connection info for browser nodes, plus a send_payment hop hint for the hub->lender channel
   * (a fresh browser node may not have that channel in its gossip graph yet; README v0.10.1 `hop_hints`).
   */
  async hubInfo() {
    type Hint = { pubkey: string; channel_outpoint: string; fee_rate: string; tlc_expiry_delta: string };
    let hopHints: Hint[] = [], hopHintsTngn: Hint[] = [];
    try {
      // hub -> lender channels: one in CKB and (since Phase 9) one in tNGN; each currency needs its own hint.
      const r = await this.fiber.listChannels({ pubkey: this.hub.pubkey });
      const ready = r.channels.filter((c) => /ready/i.test(channelStateName(c.state))) as (typeof r.channels[number] & { funding_udt_type_script?: { args?: string } | null })[];
      const hint = (c?: { channel_outpoint?: string | null }) => c?.channel_outpoint ? [{ pubkey: this.hub.pubkey, channel_outpoint: c.channel_outpoint, fee_rate: this.hub.feePpm, tlc_expiry_delta: this.hub.tlcExpiryDelta }] : [];
      hopHints = hint(ready.find((c) => !c.funding_udt_type_script));
      hopHintsTngn = this.tngn ? hint(ready.find((c) => c.funding_udt_type_script?.args?.toLowerCase() === this.tngn!.args.toLowerCase())) : [];
    } catch { hopHints = []; }
    return {
      network: "testnet", hub_pubkey: this.hub.pubkey, hub_wss_multiaddr: this.hub.wssAddr ? `${this.hub.wssAddr}/p2p/${this.hub.peerId}` : null,
      lender_node_pubkey: this.lenderPubkey, node_funding_ckb: (NODE_FUNDING_SHANNONS / 100_000_000n).toString(), hop_hints: hopHints,
      hop_hints_tngn: hopHintsTngn, tngn: this.tngn ? { label: "tNGN (testnet)", decimals: 2, script: this.tngn, auto_accept_units: "100000" } : null,
    };
  }
  private ckbQueue: Promise<unknown> = Promise.resolve();
  constructor(private readonly store: Store, private readonly fiber: FiberClient, private readonly ckb: ccc.Signer & { publicKey: string }) {}

  async init() {
    const info = await this.fiber.nodeInfo();
    this.lenderPubkey = info.pubkey;
  }

  /** HMAC-signed webhooks (Phase 11); fire-and-forget. */
  webhooks?: Webhooks;
  private emit(type: EventType, a: AgreementRec, data: Record<string, unknown>) {
    try { this.webhooks?.emit(type, { agreement_id: a.id, ...data }); } catch (e) { console.error(`webhook ${type}: ${(e as Error).message}`); }
  }

  /** tNGN (testnet xUDT) type script from /opt/titlo/data/tngn.json; tNGN agreements are refused when unset. */
  tngn?: { code_hash: Hex32; hash_type: "type"; args: Hex };
  /** UDT type script for a token-priced agreement, undefined for CKB. */
  private udtOf(a: AgreementRec) {
    if (a.currency !== "tNGN") return undefined;
    if (!this.tngn) throw new ApiError("invalid_input", "tNGN is not configured on this server");
    return this.tngn;
  }
  currencyOf(a: AgreementRec) {
    return a.currency === "tNGN"
      ? { currency: "tNGN", label: "tNGN (testnet)", unit: "tNGN base units (100 = 1 tNGN)", decimals: 2 }
      : { currency: "CKB", label: "CKB (testnet)", unit: "shannons (100000000 = 1 CKB)", decimals: 8 };
  }

  /** titlo-lock code cell (Phase 8); title custody is off when unset. */
  titleLock?: LockDeployment;
  /** titlo-lock v2 (security review): used for agreements with chainVersion 2. */
  titleLockV2?: LockDeployment;
  /** titlo-lock v3 (C29): used for every title minted from 18 Dec 2026, 14:30 UTC. */
  titleLockV3?: LockDeployment;

  /** Serialise CKB txs from the single lender wallet (avoid double-spending the same input); retry once. */
  private chainTask<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const run = async () => {
      try { return await fn(); }
      catch (e) {
        console.error(`ckb ${label} failed, retrying: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 8000));
        return fn();
      }
    };
    const p = this.ckbQueue.then(run, run);
    this.ckbQueue = p.catch(() => undefined);
    return p;
  }
  private chainWrite<K extends RecordKind>(kind: K, body: BodyByKind[K]) {
    return this.chainTask(`write ${kind}`, () => writeRecord(this.ckb, kind, body));
  }

  /** Chain version of an agreement: 2 (domain-separated) for everything created after the security review. */
  ver(a: AgreementRec): 1 | 2 { return a.chainVersion ?? 1; }
  /** titlo-lock deployment matching the agreement's chain version (v2 lock checks the tagged chain + per-cell outputs). */
  lockFor(a: AgreementRec): LockDeployment | undefined { return this.lockV3(a) ? this.titleLockV3 : this.ver(a) === 2 ? this.titleLockV2 : this.titleLock; }
  private lockV3(a: AgreementRec) { return a.onchain.title ? a.onchain.title.lockVersion === 3 : this.ver(a) === 2 && !!this.titleLockV3; }

  private async titleLockScript(a: AgreementRec) {
    const lender = (await this.ckb.getRecommendedAddressObj()).script;
    if (this.lockV3(a)) return titloLockScript(this.titleLockV3!, titloLockV3Args({ x0: a.x0, n: a.n, buyerLockHash: a.buyerLockHash, lenderLockHash: lender.hash(), windowBlocks: CHALLENGE_WINDOW_BLOCKS }));
    const args = titloLockArgs({ x0: a.x0, n: a.n, buyerLockHash: a.buyerLockHash, lenderLockHash: lender.hash(), timeoutSince: TITLE_TIMEOUT });
    return titloLockScript(this.lockFor(a)!, args);
  }

  /** Reconciled ownership ledger: settled payments credited, refunds of settled payments debited (review pt 2). */
  ledger(a: AgreementRec): LedgerEntry[] {
    return [
      ...a.receipts.map((r) => ({ kind: "credit" as const, units: r.units, ref: r.paymentHash, at: r.paidAt })),
      ...a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success" && (r.units ?? 0) > 0).map((r) => ({ kind: "debit" as const, units: r.units!, ref: r.paymentHash, at: r.at })),
    ];
  }
  unitsCredited(a: AgreementRec) { return reconcile(this.ledger(a), a.n).net; }

  /** Issue the next lender-signed access credential from the reconciled ledger. Never from a raw receipt. */
  private issueCredential(a: AgreementRec, reason: string, delta: { creditUnits?: number; debitUnits?: number; endNow?: boolean }) {
    return this.locks.run(`cred:${a.id}`, () => this.issueCredentialNow(a, reason, delta)); // one at a time: seq must increase
  }
  private async issueCredentialNow(a: AgreementRec, reason: string, delta: { creditUnits?: number; debitUnits?: number; endNow?: boolean }) {
    const t = Date.now();
    const prev = a.access?.until ?? 0;
    const until = delta.endNow ? t : accessUntil(prev, t, delta);
    const units = this.unitsCredited(a);
    const seq = (a.access?.seq ?? 0) + 1;
    const credential = await signCredential(this.ckb, { v: "titlo-access-v1", agreement_id: a.id, seq, units_credited: units, n: a.n, access_until: until, permanent: units === a.n && !a.returnedAt, issued_at: t, reason });
    a.access = { seq, until, credential };
    await this.store.save();
    return credential;
  }
  /**
   * Append every not-yet-recorded payment event to the signed receipt log. Derived from stored state and keyed, so it
   * is safe to call at any time: a crash or a repeat never loses or duplicates an entry.
   */
  syncLog(a: AgreementRec) {
    return this.locks.run(`log:${a.id}`, async () => {
      const log = (a.log ??= []);
      const have = new Set(log.map((e) => e.key));
      type Cand = Pick<ReceiptEvent, "type" | "key" | "payment_hash" | "amount" | "units" | "allocation" | "at">;
      const c: Cand[] = [];
      const t = a.onchain.title;
      if (t && BigInt(a.deposit) > 0n) c.push({ type: "deposit", key: `deposit:${t.mintTx}`, payment_hash: null, amount: a.deposit, units: 0, allocation: allocate({ deposit: a.deposit }), at: a.acceptance?.at ?? a.createdAt });
      for (const x of a.invoices.filter((x) => x.kind === "hold" && (x.receivedAt || x.state === "Received")))
        c.push({ type: "held", key: `held:${x.paymentHash}`, payment_hash: x.paymentHash, amount: x.amount, units: x.units, allocation: allocate({}), at: x.receivedAt ?? x.createdAt });
      for (const r of a.receipts) c.push({ type: "paid", key: `paid:${r.paymentHash}`, payment_hash: r.paymentHash, amount: r.amount, units: r.units, allocation: allocate({ ownership: r.amount }), at: r.paidAt });
      for (const r of a.refunds) {
        const units = r.units ?? a.invoices.find((x) => x.paymentHash === r.paymentHash)?.units ?? 0;
        if (r.kind === "hold_cancel") c.push({ type: r.reason === "hold_expired" ? "expired" : "cancelled", key: `released:${r.paymentHash}`, payment_hash: r.paymentHash, amount: r.amount, units, allocation: allocate({}), at: r.at });
        else if (r.status === "Success") c.push(r.kind === "keysend"
          ? { type: "refunded", key: `refunded:${r.paymentHash}`, payment_hash: r.paymentHash, amount: r.amount, units: r.units ?? 0, allocation: allocate({ refund: r.amount }), at: r.at }
          : { type: "rebated", key: `rebated:${r.paymentHash}`, payment_hash: r.paymentHash, amount: r.amount, units: 0, allocation: allocate({ rebate: r.amount }), at: r.at });
      }
      for (const x of a.tenders) c.push({ type: "attempt_refused", key: `attempt:${x.id}`, payment_hash: null, amount: x.amount, units: 0, allocation: allocate({}), at: x.at });
      const add = c.filter((x) => !have.has(x.key)).sort((x, y) => x.at.localeCompare(y.at));
      for (const x of add) {
        const prev = log.length ? await receiptHash(log[log.length - 1]!) : null;
        log.push(await signReceiptEvent(this.ckb, { v: "titlo-receipt-v1", agreement_id: a.id, agreement_version: `${this.ver(a)}:${a.x0}`, seq: log.length + 1, currency: a.currency ?? "CKB", ...x, prev }));
      }
      if (add.length) await this.store.save();
      return log;
    });
  }
  /** Solar only: one code per payment (held or settled, whichever comes first), a lock code on return, a permanent one at the end. */
  private syncCodes(a: AgreementRec) {
    if (a.assetType !== "solar" || !a.acceptance) return Promise.resolve();
    return this.locks.run(`log:${a.id}`, async () => {
      const s = (a.paygo ??= newPaygo());
      const n = s.codes.length, k = paygoKey(this.seed(a), a.id);
      const days = [...a.invoices.filter((x) => x.cooling && x.state === "Received"), ...a.receipts].map((x) => ({ key: `pay:${x.paymentHash}`, units: x.units, at: "paidAt" in x ? x.paidAt : x.receivedAt ?? now() })).sort((x, y) => x.at.localeCompare(y.at));
      if (!a.returnedAt) for (const d of days) issueCode(s, k, { key: d.key, kind: "add_days", days: d.units, at: d.at });
      if (a.returnedAt) issueCode(s, k, { key: "return", kind: "lock", at: a.returnedAt });
      else if (await this.completion(a)) issueCode(s, k, { key: "complete", kind: "unlock_forever", at: now() });
      if (s.codes.length !== n) await this.store.save();
    });
  }
  private solar(id: string) {
    const a = this.must(id);
    if (a.assetType !== "solar") throw new ApiError("invalid_input", "this agreement is not for a solar device");
    return a;
  }
  async solarCodes(id: string) {
    const a = this.solar(id);
    await this.syncCodes(a);
    const d = a.paygo?.device;
    return { simulated: true, codes: a.paygo?.codes ?? [], device: { until: d?.until ?? 0, permanent: d?.permanent ?? false } };
  }
  async solarEnter(id: string, code: string) {
    const a = this.solar(id);
    await this.syncCodes(a);
    const s = (a.paygo ??= newPaygo());
    const r = enterCode(s, paygoKey(this.seed(a), a.id), code);
    await this.store.save();
    return { ...r, simulated: true, device: { until: s.device.until, permanent: s.device.permanent } };
  }
  async receiptLog(id: string) {
    const a = this.must(id);
    const log = await this.syncLog(a);
    return { log, log_head: log.length ? await receiptHash(log[log.length - 1]!) : null, lender_pubkey: a.lenderCkbPubkey };
  }
  /** A refund or rebate that was still travelling: ask our node for the final result ("Recovery pending" until then). */
  private async refreshRefunds(a: AgreementRec) {
    for (const r of a.refunds.filter((x) => x.kind !== "hold_cancel" && (x.status === "Created" || x.status === "Inflight"))) {
      const { status } = await this.fiber.getPayment(r.paymentHash);
      if (status === r.status) continue;
      r.status = status;
      const ret = a.returns.find((x) => x.refundPaymentHash === r.paymentHash);
      if (ret) ret.status = status === "Success" ? "refunded" : `refund_${status.toLowerCase()}`;
      await this.store.save();
      if (status === "Success" && r.units) await this.issueCredential(a, "refund confirmed", a.returnedAt ? { endNow: true } : { debitUnits: r.units });
    }
  }

  /** Buyer: the latest device-access credential. */
  async credential(id: string) {
    const a = this.must(id);
    return { credential: a.access?.credential ?? null, units_credited: this.unitsCredited(a), completion: await this.completion(a) };
  }

  /** Mint the title Spore + deposit cell under titlo-lock once the buyer has accepted (build spec 6.3). Idempotent. */
  private async maybeMintTitle(a: AgreementRec) {
    if (!this.lockFor(a) || a.returnedAt || a.onchain.title || !a.buyerAddress || !a.onchain.agreementTx || (a.onchain.titleAttempts ?? 0) >= 3) return;
    a.onchain.titleAttempts = (a.onchain.titleAttempts ?? 0) + 1;
    await this.store.save();
    const v3 = this.lockV3(a), lock = await this.titleLockScript(a);
    // CKB agreement: the deposit cell holds max(deposit, 160 CKB). tNGN agreement: it holds the tNGN deposit as an
    // xUDT amount (minted by the lender = issuer, owner mode) in a 240 CKB cell.
    const udt = this.udtOf(a);
    const deposit = udt ? TOKEN_DEPOSIT_CELL : BigInt(a.deposit) > MIN_DEPOSIT_CELL ? BigInt(a.deposit) : MIN_DEPOSIT_CELL;
    try {
      const m = await this.chainTask("mint title", () => mintTitle(this.ckb, { lock, depositShannons: deposit, content: {
        titlo: "title", v: 1, network: "testnet", agreement_id: a.id, asset_type: a.assetType, asset: a.assetDescription, n: a.n, agreement_tx: a.onchain.agreementTx,
        ...(udt ? { currency: "tNGN" } : {}),
      }, ...(udt ? { depositUdt: { type: { codeHash: udt.code_hash, hashType: udt.hash_type, args: udt.args }, amount: BigInt(a.deposit) } } : {}) }));
      a.onchain.title = { sporeId: m.sporeId, mintTx: m.txHash, depositOutPoint: { txHash: m.depositOutPoint.txHash, index: 0 }, depositShannons: deposit.toString(), lockArgs: lock.args, ...(v3 ? { lockVersion: 3 as const } : {}), ...(udt ? { depositUdt: a.deposit } : {}) };
    } catch (e) { a.onchain.errors.push(`${now()} mint title: ${(e as Error).message.slice(0, 200)}`); }
    await this.store.save();
  }

  /** Release title + deposit to the buyer with the final receipt x_N (path a). Anyone holding x_N may call it. */
  async releaseTitle(id: string, link?: Hex32) {
    const a = this.must(id);
    const t = a.onchain.title;
    if (!this.lockFor(a) || !t) throw new ApiError("not_found", "no title held for this agreement");
    if (t.releaseTx) return { release_tx: t.releaseTx, explorer: EXPLORER + t.releaseTx, already: true };
    if (!a.buyerAddress) throw new ApiError("invalid_input", "buyer address unknown");
    const to = (await ccc.Address.fromString(a.buyerAddress, this.ckb.client)).script;
    const xN = link ?? (a.chain.last >= a.n && this.unitsCredited(a) === a.n ? await linkAt(this.seed(a), a.id, a.n, a.n, this.ver(a)) : undefined);
    if (!xN) throw new ApiError("invalid_input", "final receipt x_N required (agreement not completed)");
    // Check off-chain first so bad links never reach the chain (titlo-lock would reject them anyway).
    if (link && !(await verifyLink(link, a.n, a.x0, { n: a.n, version: this.ver(a) }))) throw new ApiError("invalid_input", `not the final receipt: hashing it ${a.n} times does not give x0`);
    let r: { txHash: string };
    // Lock v3: our signature on this transaction is the completion authorisation, so the reconciled ledger decides, not the receipt.
    if (t.lockVersion === 3 && !(await this.completion(a))) throw new ApiError("invalid_input", "the ledger does not show every instalment paid", { credited: this.unitsCredited(a), n: a.n });
    try { r = t.lockVersion === 3 ? await this.chainTask("release title", async () => {
      const txHash = await this.ckb.sendTransaction(await buildComplete(this.ckb, { deployment: this.lockFor(a)!, sporeId: t.sporeId, depositOutPoint: t.depositOutPoint }, { link: xN, to }));
      await waitCommitted(this.ckb.client, txHash, 300_000);
      return { txHash };
    }) : await this.chainTask("release title", () => releaseTitle(this.ckb.client, { deployment: this.lockFor(a)!, sporeId: t.sporeId, depositOutPoint: t.depositOutPoint, link: xN, to })); }
    catch (e) { throw new ApiError("invalid_input", "release rejected by CKB (titlo-lock): wrong receipt or already spent", { cause: (e as Error).message.slice(0, 300) }); }
    t.releaseTx = r.txHash; t.releasedAt = now();
    await this.store.save();
    this.emit("title.released", a, { spore_id: t.sporeId, release_tx: r.txHash, buyer_address: a.buyerAddress });
    return { release_tx: r.txHash, explorer: EXPLORER + r.txHash, already: false };
  }

  /** Signed once the reconciled ledger shows every instalment paid and the product was not returned (C29, C31). */
  private async completion(a: AgreementRec): Promise<SignedCompletion | null> {
    if (a.returnedAt || this.unitsCredited(a) !== a.n) return null;
    if (!a.completion) {
      a.completion = await signCompletion(this.ckb, { v: "titlo-completion-v1", agreement_id: a.id, units_credited: a.n, n: a.n, open_disputes: 0, issued_at: Date.now() });
      await this.store.save();
    }
    return a.completion;
  }

  /**
   * Lock v3, buyer-started release: CKB is the judge, we only follow it. If the ledger shows unpaid days (a refund
   * after the final receipt), answer with a public challenge record; otherwise let the window run out.
   */
  private async watchPending(a: AgreementRec) {
    const t = a.onchain.title;
    if (!t || t.lockVersion !== 3 || t.releaseTx || t.returnRelease?.txHash || a.chain.last < a.n || Date.now() - (this.pendingSeen.get(a.id) ?? 0) < 60_000) return;
    this.pendingSeen.set(a.id, Date.now());
    const s = await titleState(this.ckb.client, this.titleLockV3!, t.sporeId, a.buyerLockHash);
    if (s.state === "pending" && this.unitsCredited(a) < a.n) {
      const log = await this.syncLog(a), g = { deployment: this.titleLockV3!, sporeId: t.sporeId, depositOutPoint: s.depositOutPoint! };
      const h = await this.chainTask("challenge release", async () => {
        const txHash = await this.ckb.sendTransaction(await buildChallenge(this.ckb, g, this.unitsCredited(a), log.length ? await receiptHash(log[log.length - 1]!) : ZERO32));
        await waitCommitted(this.ckb.client, txHash, 300_000);
        return txHash;
      });
      t.depositOutPoint = { txHash: h, index: 1 };
      await this.store.save();
    } else if (s.state === "buyer") {
      const c = await findTitleTx(this.ckb.client, t.sporeId);
      t.releaseTx = c ?? "0x"; t.releasedAt = now();
      await this.store.save();
      this.emit("title.released", a, { spore_id: t.sporeId, release_tx: t.releaseTx, buyer_address: a.buyerAddress, mode: "challenge window ended" });
    }
  }
  private pendingSeen = new Map<string, number>();

  private async maybeReleaseTitle(a: AgreementRec) {
    await this.watchPending(a);
    if (SILENT.has(a.id.toLowerCase())) return;
    const t = a.onchain.title;
    if (!t || t.releaseTx || a.returnedAt || this.unitsCredited(a) < a.n || (a.onchain.releaseAttempts ?? 0) >= 3) return;
    a.onchain.releaseAttempts = (a.onchain.releaseAttempts ?? 0) + 1;
    try { await this.releaseTitle(a.id); } catch (e) { a.onchain.errors.push(`${now()} release title: ${(e as Error).message.slice(0, 200)}`); await this.store.save(); }
  }

  /** Conditional payments outside the instalments: paid audits, usage batches, care steps. */
  side?: import("./side.js").SidePayments;
  enableSide(auditor?: ContractAuditor) { this.side = new SidePayments(this.store, this.fiber, this.ckb, () => this.tngn, auditor); this.side.webhooks = this.webhooks; return this.side; }
  agreement(id: string) { return this.must(id); }
  private must(id: string): AgreementRec {
    const a = this.store.get(id);
    if (!a) throw new ApiError("not_found", "agreement not found", { id });
    return a;
  }
  private seed(a: AgreementRec) { return this.store.decryptSeed(a.seedEnc); }

  /** Constant-time check of a per-agreement buyer token. */
  buyerTokenOk(id: string, token: string): boolean {
    const a = this.store.get(id);
    if (!a?.buyerTokenHash || !token) return false;
    const h = Buffer.from(createHash("sha256").update(token).digest());
    const is = (x: string) => { const want = Buffer.from(x.slice(2), "hex"); return h.length === want.length && timingSafeEqual(h, want); };
    return is(a.buyerTokenHash) || !!a.signInKeys?.some((k) => k.until > Date.now() && is(k.hash));
  }

  private signIns = new Map<string, number>();
  /** One-time text for signing in. It is not an agreement and moves nothing. */
  signInText() {
    const t = Date.now(), code = randomBytes(16).toString("hex");
    for (const [k, until] of this.signIns) if (until < t || this.signIns.size > 2000) this.signIns.delete(k);
    this.signIns.set(code, t + 300_000);
    return { message: `Titlo (CKB testnet) - sign in to titlo.xyz and show my agreements. This accepts nothing and pays nothing. Code ${code}` };
  }
  /**
   * Finds the buyer's agreements on a new device. The match is on the passkey that signed the acceptance,
   * never on an address the caller names. Each match gets a fresh buyer key for 90 days (the newest five are kept).
   */
  async signIn(i: { message: string; signature: string; identity: string; signType: string }) {
    const code = / Code ([0-9a-f]{32})$/.exec(i.message)?.[1] ?? "", until = this.signIns.get(code);
    this.signIns.delete(code);
    if (!until || until < Date.now() || !i.message.startsWith("Titlo (CKB testnet) - sign in to titlo.xyz")) throw new ApiError("not_authorised", "this sign-in has run out; try again");
    let ok = false;
    try { ok = await ccc.Signer.verifyMessage(i.message, new ccc.Signature(i.signature, i.identity, i.signType as ccc.SignerSignType)); } catch { ok = false; }
    if (!ok) throw new ApiError("not_authorised", "the signature does not match");
    const who = passkeyOf(i.identity, i.signType), mine = this.store.all().filter((a) => a.acceptance && passkeyOf(a.acceptance.identity, a.acceptance.signType) === who);
    const out = mine.map((a) => {
      const key = randomBytes(24).toString("hex");
      a.signInKeys = [...(a.signInKeys ?? []).filter((k) => k.until > Date.now()).slice(-4), { hash: tokenHash(key), until: Date.now() + 90 * 86_400_000 }];
      return { id: a.id, asset: a.assetDescription, buyer_token: key };
    });
    if (out.length) await this.store.save();
    return { agreements: out };
  }

  private agreementBody(a: AgreementRec): AgreementBody {
    return {
      agreement_id: a.id, network: "testnet", lender_pubkey: a.lenderCkbPubkey, lender_node_pubkey: a.lenderPubkey, x0: a.x0, n: a.n,
      unit_price: a.unitPrice, cash_price: a.cashPrice, hp_price: a.hpPrice, deposit: a.deposit, buyer_lock_hash: a.buyerLockHash,
      asset_type: a.assetType, threshold: `${a.threshold.num}/${a.threshold.den}`, ...(this.ver(a) === 2 ? { chain_version: 2 as const } : {}),
      ...(a.currency === "tNGN" ? { currency: "tNGN" as const, udt_type_script: this.udtOf(a) } : {}),
      ...(a.acceptance ? { buyer_acceptance: { address: a.acceptance.address, message: a.acceptance.message, signature: a.acceptance.signature, identity: a.acceptance.identity, sign_type: a.acceptance.signType } } : {}),
    };
  }

  acceptanceText(id: string) {
    const a = this.must(id);
    return acceptanceMessage({ agreement_id: a.id, x0: a.x0, n: a.n, unit_price: a.unitPrice, hp_price: a.hpPrice, deposit: a.deposit, ...(a.currency === "tNGN" ? { currency: "tNGN" as const } : {}) });
  }

  /**
   * Buyer accepts with a CKB wallet signature (JoyID passkey). Verified with CCC Signer.verifyMessage,
   * then the lender writes the agreement cell (with the buyer's lock hash + acceptance) to CKB testnet.
   */
  async accept(id: string, i: { address: string; signature: string; identity: string; signType: string }) {
    const a = this.must(id);
    if (a.acceptance) throw new ApiError("invalid_input", "agreement already accepted", { agreement_tx: a.onchain.agreementTx });
    this.demoUsable(a);
    const message = this.acceptanceText(id);
    const sig = new ccc.Signature(i.signature, i.identity, i.signType as ccc.SignerSignType);
    let ok = false;
    try { ok = await ccc.Signer.verifyMessage(message, sig); } catch { ok = false; }
    if (!ok) throw new ApiError("not_authorised", "acceptance signature does not verify");
    let lock: ccc.Script;
    try { lock = (await ccc.Address.fromString(i.address, this.ckb.client)).script; }
    catch { throw new ApiError("invalid_input", "not a CKB testnet address"); }
    if (!i.address.startsWith("ckt1")) throw new ApiError("invalid_input", "testnet (ckt1) address required");
    a.buyerAddress = i.address;
    a.buyerLockHash = lock.hash() as Hex32;
    a.acceptance = { address: i.address, message, signature: i.signature, identity: i.identity, signType: i.signType, at: now() };
    await this.store.save();
    const w = await this.chainWrite("agreement", this.agreementBody(a));
    a.onchain.agreementTx = w.txHash;
    await this.store.save();
    return { agreement_id: a.id, buyer_lock_hash: a.buyerLockHash, agreement_tx: w.txHash, explorer: w.explorer };
  }

  /** Register the buyer's browser Fiber node (used for refunds by keysend). */
  async registerNode(id: string, nodePubkey: string) {
    const a = this.must(id);
    a.buyerPubkey = nodePubkey;
    await this.store.save();
    return { agreement_id: a.id, buyer_node_pubkey: nodePubkey };
  }

  hubNode?: FiberClient;
  /**
   * The buyer lost the phone that held a channel. The request is signed by that phone's node key (it is in the
   * buyer's backup), so nobody else can close it. The hub then closes with its own latest state; the buyer's side
   * stays locked to the buyer's key on CKB, and Titlo cannot take it.
   */
  async closeOldChannel(id: string, b: { channel_id: string; at: string; signature: string }) {
    const a = this.must(id);
    if (!this.hubNode) throw new ApiError("not_found", "closing old channels is switched off on this server");
    if (!a.buyerPubkey) throw new ApiError("invalid_input", "this agreement has no payment node yet");
    if (!(Math.abs(Date.now() - Date.parse(b.at)) < 10 * 60_000)) throw new ApiError("not_authorised", "the request is too old; try again");
    const identity = a.buyerPubkey.startsWith("0x") ? a.buyerPubkey : `0x${a.buyerPubkey}`;
    const ok = await ccc.Signer.verifyMessage(closeMessage(id, b.channel_id, b.at), new ccc.Signature(b.signature, identity, ccc.SignerSignType.CkbSecp256k1)).catch(() => false);
    if (!ok) throw new ApiError("not_authorised", "not signed by this agreement's payment node");
    const { channels } = await this.hubNode.listChannels({ pubkey: a.buyerPubkey.replace(/^0x/, ""), include_closed: true });
    const ch = channels.find((c) => c.channel_id.toLowerCase() === b.channel_id.toLowerCase());
    if (!ch) throw new ApiError("not_found", "the hub has no such channel with this node");
    if (channelStateName(ch.state) !== "ChannelReady") return { channel_id: ch.channel_id, closing: true, already: true };
    if (ch.pending_tlcs.length) throw new ApiError("invalid_input", "a payment is still being held in this channel; it has to be settled or given back first");
    await this.hubNode.forceClose(ch.channel_id);
    return { channel_id: ch.channel_id, closing: true, already: false };
  }

  /**
   * Testnet only: once per agreement, the lender wallet sends starter CKB to the buyer's browser-node key
   * so it can open its own channel to the hub (logged demo fallback for JoyID external funding).
   */
  async fundNode(id: string, address: string) {
    const a = this.must(id);
    if (a.nodeFunding) return { ...a.nodeFunding, explorer: EXPLORER + a.nodeFunding.txHash, already: true };
    if (a.demo && !a.acceptance) throw new ApiError("invalid_input", "accept the agreement first");
    if (!address.startsWith("ckt1")) throw new ApiError("invalid_input", "testnet (ckt1) address required");
    let lock: ccc.Script;
    try { lock = (await ccc.Address.fromString(address, this.ckb.client)).script; }
    catch { throw new ApiError("invalid_input", "not a CKB testnet address"); }
    // tNGN agreement: also mint tNGN (lender = issuer, owner mode) to the buyer's node so it can open a tNGN channel.
    // At least 2,500 tNGN: enough for the whole price, and what is left after a demo can still open a new channel
    // (the hub auto-accepts tNGN channels from 1,000 tNGN).
    const udt = this.udtOf(a);
    const tngnUnits = udt ? (BigInt(a.hpPrice) * 11n / 10n > 250_000n ? BigInt(a.hpPrice) * 11n / 10n : 250_000n) : 0n;
    const run = async () => {
      const tx = ccc.Transaction.from({
        outputs: [{ lock, capacity: NODE_FUNDING_SHANNONS }, ...(udt ? [{ lock, type: { codeHash: udt.code_hash, hashType: udt.hash_type, args: udt.args }, capacity: 150n * 100_000_000n }] : [])],
        outputsData: ["0x", ...(udt ? [ccc.hexFrom(ccc.numLeToBytes(tngnUnits, 16))] : [])],
      });
      if (udt) await tx.addCellDepsOfKnownScripts(this.ckb.client, ccc.KnownScript.XUdt);
      await tx.completeInputsByCapacity(this.ckb);
      await tx.completeFeeBy(this.ckb);
      const h = await this.ckb.sendTransaction(tx);
      // Recorded as soon as it is sent: a slow confirmation must not let a retry fund the node twice.
      a.nodeFunding = { address, amount: NODE_FUNDING_SHANNONS.toString(), txHash: h, at: now(), ...(udt ? { tngnUnits: tngnUnits.toString() } : {}) };
      await this.store.save();
      await waitCommitted(this.ckb.client, h, 180_000);
    };
    const p = this.ckbQueue.then(run, run);
    this.ckbQueue = p.catch(() => undefined);
    await p;
    const f = a.nodeFunding!;
    return { ...f, explorer: EXPLORER + f.txHash, already: false };
  }

  /** Serialises state-changing buyer calls per agreement: parallel requests must not be funded or refunded twice. */
  readonly locks = new KeyedLock();
  demoLimits?: DemoLimits;
  /** Demo agreements per visitor address for the current UTC day. In memory only: visitor addresses are never stored. */
  private demoAddr = { day: "", n: new Map<string, number>() };

  /** Public "Try the demo": a fresh tNGN agreement for one visitor, within the caps in src/demo.ts. */
  createDemo(address: string, asset: "bike" | "solar" = "bike") {
    return this.locks.run("demo", async () => {
      const l = this.demoLimits;
      if (!l || l.perDay < 1 || !this.tngn) throw new ApiError("not_found", "the public demo is switched off");
      const day = now().slice(0, 10);
      if (this.demoAddr.day !== day) this.demoAddr = { day, n: new Map() };
      const used = this.demoAddr.n.get(address) ?? 0;
      const demos = this.store.all().filter((a) => a.demo).map((a) => ({ createdAt: a.createdAt, accepted: !!a.acceptance, funded: !!a.nodeFunding }));
      checkDemoLimits(l, demos, used, await this.ckb.getBalance());
      // 7 x 100 tNGN + 100 deposit: Protected after 3 days paid for solar (1/2), 4 for the bike (3/5); complete after 7. Small, to spare hub liquidity.
      const a = await this.createAgreement({ assetType: asset, assetDescription: asset === "solar" ? "Demo solar home kit (testnet)" : "Demo motorbike (testnet)", n: 7, currency: "tNGN",
        coolingOffDays: 0, unitPrice: 10_000n, cashPrice: 70_000n, hpPrice: 80_000n, deposit: 10_000n, demo: true, schemeId: DEMO_SCHEME });
      const lenderToken = randomBytes(24).toString("hex");
      this.must(a.id).lenderTokenHash = tokenHash(lenderToken);
      await this.store.save();
      this.demoAddr.n.set(address, used + 1);
      return { id: a.id, buyer_token: a.buyerToken, lender_token: lenderToken, network: "testnet" };
    });
  }
  private demoUsable(a: AgreementRec) {
    if (a.demo && demoExpired(a.createdAt, !!a.acceptance)) throw new ApiError("limit_exceeded", "this demo expired (not accepted within 24 hours); start a new one");
  }

  async createAgreement(i: CreateAgreementInput): Promise<AgreementRec & { buyerToken: string }> {
    if (i.hpPrice < i.cashPrice) throw new ApiError("invalid_input", "hire-purchase price must be >= cash price");
    if (i.deposit + BigInt(i.n) * i.unitPrice !== i.hpPrice)
      throw new ApiError("invalid_input", "deposit + n × unitPrice must equal hpPrice", {
        expected: (i.deposit + BigInt(i.n) * i.unitPrice).toString(),
      });
    if (i.currency === "tNGN" && !this.tngn) throw new ApiError("invalid_input", "tNGN is not configured on this server");
    const seed = bytesToHex(randomBytes(32));
    const id = bytesToHex(randomBytes(32));
    const a: AgreementRec = {
      id, createdAt: now(), assetType: i.assetType, assetDescription: i.assetDescription, n: i.n,
      unitPrice: i.unitPrice.toString(), cashPrice: i.cashPrice.toString(), hpPrice: i.hpPrice.toString(),
      deposit: i.deposit.toString(),
      // build spec §3: Protected after half; three-fifths for motor vehicles, which includes motorbikes (C9).
      threshold: i.assetType === "car" || i.assetType === "bike" ? { num: 3, den: 5 } : { num: 1, den: 2 },
      buyerPubkey: i.buyerPubkey ?? "", buyerLockHash: i.buyerLockHash ?? ZERO32, buyerTokenHash: undefined, lenderPubkey: this.lenderPubkey, lenderCkbPubkey: this.ckb.publicKey,
      x0: await chainRoot(seed, id, i.n, 2), seedEnc: this.store.encryptSeed(seed), chainVersion: 2,
      chain: newChainState(i.n), invoices: [], receipts: [], refunds: [], returns: [], tenders: [],
      onchain: { anchors: [], errors: [] },
      ...(i.currency === "tNGN" ? { currency: "tNGN" as const } : {}),
      coolingOffDays: i.coolingOffDays ?? COOLING_OFF_DAYS_DEFAULT,
      ...(i.schemeId ? { schemeId: i.schemeId } : {}),
      ...(i.demo ? { demo: true as const } : {}),
    };
    const buyerToken = randomBytes(24).toString("hex");
    a.buyerTokenHash = bytesToHex(createHash("sha256").update(buyerToken).digest()) as Hex32;
    this.store.put(a);
    await this.store.save();
    // With a known buyer lock (API/e2e use) the agreement cell is written now; otherwise when the buyer accepts.
    if (i.buyerLockHash) {
      const w = await this.chainWrite("agreement", this.agreementBody(a));
      a.onchain.agreementTx = w.txHash;
      await this.store.save();
    }
    return { ...a, buyerToken };
  }

  /** Buyer/lender view: everything except secrets (seed, token hash). */
  privateView(a: AgreementRec) {
    const { seedEnc: _secret, buyerTokenHash: _t, lenderTokenHash: _l, shares: _s, buyerToken: _bt, chain, ...rest } = a as AgreementRec & { buyerToken?: string };
    // Encrypted hold preimages stay in the store too.
    return { ...rest, invoices: rest.invoices.map(({ holdPreimageEnc: _h, ...x }) => x), chain: { n: chain.n, last: chain.last } };
  }

  /**
   * Public view (review pt 8): terms, progress and on-chain references only. No receipts, invoices, payment hashes,
   * refunds, buyer node id or address: repayment details are shared only by the buyer (POST /share).
   */
  publicView(a: AgreementRec) {
    return {
      id: a.id, createdAt: a.createdAt, assetType: a.assetType, assetDescription: a.assetDescription, n: a.n,
      unitPrice: a.unitPrice, cashPrice: a.cashPrice, hpPrice: a.hpPrice, deposit: a.deposit, threshold: a.threshold, x0: a.x0,
      lenderPubkey: a.lenderPubkey, lenderCkbPubkey: a.lenderCkbPubkey, ...(a.currency ? { currency: a.currency } : {}),
      coolingOffDays: a.coolingOffDays ?? 0, returnedAt: a.returnedAt ?? null, chainVersion: a.chainVersion ?? 1,
      ...(a.acceptance ? { acceptance: { at: a.acceptance.at } } : {}),
      chain: { n: a.chain.n, last: a.chain.last },
      onchain: { agreementTx: a.onchain.agreementTx, protectedTx: a.onchain.protectedTx, anchors: a.onchain.anchors.map((x) => ({ j: x.j, txHash: x.txHash })) },
    };
  }

  publicViewById(id: string) { return this.publicView(this.must(id)); }
  privateViewById(id: string) { return this.privateView(this.must(id)); }

  status(id: string) {
    const a = this.must(id);
    const paid = a.receipts.reduce((s, r) => s + BigInt(r.amount), 0n);
    const refunded = a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").reduce((s, r) => s + BigInt(r.amount), 0n);
    const total = BigInt(a.deposit) + paid - refunded;
    const hp = BigInt(a.hpPrice);
    // s.9: "paid or tendered" (docs/product.md). The on-chain Protected cell is written only when receipts alone reach it.
    const s9 = s9Status(this.statementInput(a));
    const isProtected = s9.reached_by_receipts_alone; // a buyer-declared payment attempt is evidence, not payment (C9)
    let next: number | null = null;
    const pb = this.planBase(a);
    // v2 invoices are masked with a fresh nonce: an unpaid one burns nothing, so one unit is always payable (C14).
    try { next = this.ver(a) === 2 ? (pb.last < a.n ? 1 : null) : minUnits(pb, 1); } catch { next = null; }
    const led = reconcile(this.ledger(a), a.n);
    return {
      agreement_id: a.id,
      network: "testnet",
      chain_version: this.ver(a),
      ...this.currencyOf(a),
      // Payment receipts (gross), refunds of settled units, and the reconciled ownership progress (review pt 2).
      units_paid: led.credited,
      units_refunded: led.debited,
      units_credited: led.net,
      units_total: a.n,
      instalments_paid: paid.toString(),
      refunded: refunded.toString(),
      // Sent by the lender's node but not confirmed yet: "Recovery pending".
      recovery_pending: a.refunds.filter((r) => r.kind !== "hold_cancel" && (r.status === "Created" || r.status === "Inflight")).reduce((s, r) => s + BigInt(r.amount), 0n).toString(),
      deposit: a.deposit,
      total_paid: total.toString(),
      hp_price: a.hpPrice,
      remaining: (hp - total > 0n ? hp - total : 0n).toString(),
      threshold: `${a.threshold.num}/${a.threshold.den}`,
      protected: isProtected,
      protected_by_receipts: s9.reached_by_receipts_alone,
      tendered: s9.tendered.toString(),
      paid_or_tendered: s9.paid_or_tendered.toString(),
      percent_complete: s9.percent_of_hp_price,
      title_released: !!a.onchain.title?.releaseTx,
      cooling_off: { days: a.coolingOffDays ?? 0, ends_at: new Date(this.coolingEnd(a)).toISOString(), active: this.inCooling(a) },
      returned_at: a.returnedAt ?? null,
      deposit_returned_tx: a.onchain.title?.returnRelease?.txHash ?? null,
      min_units_next_invoice: next,
      holds_pending: a.invoices.filter((x) => x.kind === "hold" && x.state === "Received").map((x) => ({ day: x.preimageIndex, payment_hash: x.paymentHash, deadline: x.holdDeadline })),
      completed: led.net === a.n && !a.returnedAt,
      onchain: { agreement_tx: a.onchain.agreementTx ?? null, protected_tx: a.onchain.protectedTx ?? null, anchors: a.onchain.anchors.map((x) => ({ j: x.j, tx: x.txHash })), title_spore: a.onchain.title?.sporeId ?? null, title_release_tx: a.onchain.title?.releaseTx ?? null },
    };
  }

  /** Inputs for the Hire-Purchase Act computations (packages/core/src/statements.ts). */
  statementInput(a: AgreementRec, asOf = Date.now()): StatementInput {
    return {
      n: a.n, unitPrice: BigInt(a.unitPrice), deposit: BigInt(a.deposit), hpPrice: BigInt(a.hpPrice), cashPrice: BigInt(a.cashPrice),
      threshold: a.threshold, start: Date.parse(a.acceptance?.at ?? a.createdAt), asOf, unitsPaid: reconcile(this.ledger(a), a.n).net,
      receipts: a.receipts.map((r) => ({ j: r.j, units: r.units, amount: BigInt(r.amount), at: r.paidAt })),
      refunds: a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").map((r) => ({ amount: BigInt(r.amount), at: r.at, reason: r.reason })),
      tenders: a.tenders.map((t) => ({ amount: BigInt(t.amount), at: t.at, method: t.method })),
      graceDays: (a.grace ?? []).reduce((s, g) => s + g.days, 0),
    };
  }

  /** Cancel a still-Open invoice so only one payable invoice exists per agreement. */
  private async retireOpen(a: AgreementRec) {
    for (const inv of a.invoices.filter((x) => x.state === "Open")) {
      try {
        await this.fiber.cancelInvoice(inv.paymentHash);
        this.close(inv, "Cancelled", "superseded");
      } catch (e) {
        if (!(e instanceof FiberRpcError)) throw e;
        await this.refreshInvoice(a, inv); // likely paid or received meanwhile
        if (inv.state === "Open") throw e;
      }
    }
  }

  async requestInvoice(id: string, units: number, kind: "normal" | "hold", holdSeconds = 86_400) {
    const a = this.must(id);
    if (a.returnedAt) throw new ApiError("invalid_input", "the product was returned; this agreement has ended", { returned_at: a.returnedAt });
    // During the cooling-off window every payment is a hold (docs/product.md). Cooling-off holds stack: they are all
    // settled together at the window end or all cancelled on a return, so their chain links never split.
    const cooling = kind === "normal" && this.inCooling(a);
    const blocked = () => {
      // One chain invoice at a time: a payment still settling must be credited before the next one is planned.
      if (a.invoices.some((x) => x.kind === "normal" && x.state === "Received")) throw new ApiError("hold_pending", "a payment is still settling; try again in a few seconds");
      const r = a.invoices.filter((x) => x.kind === "hold" && x.state === "Received");
      return r.some((x) => !x.cooling) || (r.length > 0 && !cooling);
    };
    if (blocked()) throw new ApiError("hold_pending", "a held payment awaits the lender's settle/cancel decision");
    await this.retireOpen(a);
    if (blocked()) throw new ApiError("hold_pending", "a held payment awaits the lender's settle/cancel decision");
    const v = this.ver(a);
    const seed = this.seed(a);
    const conditional = cooling || kind === "hold";
    let plan: InvoicePlan, hash: Hex32, normalPreimage: Hex32 | undefined, holdPreimageEnc: string | undefined, nonce: Hex32 | undefined;
    if (v === 2) {
      if (conditional) {
        // Review pt 3: conditional invoices use an independent random payment hash, unrelated to the chain. The link is
        // credited only after verified settlement (refreshInvoice -> applyCredit).
        const k = kind === "hold" && !cooling ? 1 : units;
        const base = this.planBase(a);
        if (k < 1 || base.last + k > a.n) throw new ApiError("chain_exhausted", `only ${a.n - base.last} units remain`, { units: k });
        plan = { units: k, preimageIndex: base.last + k, hashIndex: -1 };
        const r = bytesToHex(randomBytes(32)) as Hex32;
        hash = await sha256(r);
        holdPreimageEnc = this.store.encryptSeed(r);
      } else {
        const base = this.planBase(a);
        if (units < 1 || base.last + units > a.n) throw new ApiError("chain_exhausted", `only ${a.n - base.last} units remain`, { units });
        plan = { units, preimageIndex: base.last + units, hashIndex: -1 };
        nonce = bytesToHex(randomBytes(32)) as Hex32;
        normalPreimage = await maskLink(await linkAt(seed, a.id, a.n, plan.preimageIndex, 2), a.id, nonce);
        hash = await sha256(normalPreimage); // fresh per nonce and never a chain link
      }
    } else {
      plan = kind === "hold" ? planHold(a.chain) : planInvoice(this.planBase(a), units, 1);
      hash = await linkAt(seed, a.id, a.n, plan.hashIndex, 1);
      if (!conditional) normalPreimage = await linkAt(seed, a.id, a.n, plan.preimageIndex, 1);
    }
    const amount = priceFor(plan.units, BigInt(a.unitPrice));
    const description = `Titlo ${a.assetType} ${a.id.slice(0, 10)} units ${plan.preimageIndex - plan.units + 1}-${plan.preimageIndex} (testnet) ${TERMS_VERSION}${nonce ? ` ${nonceTag(nonce)}` : ""}`;
    const t0 = Date.now();
    const coolDeadline = this.coolingEnd(a) + COOLING_HOLD_MARGIN_MS;
    const params = cooling
      ? holdInvoiceParams({ paymentHash: hash, amount, description: `${description} cooling-off hold`, expirySec: Math.ceil((coolDeadline - t0) / 1000),
          finalExpiryDeltaMs: Math.min(MAX_FINAL_EXPIRY_DELTA_MS - DAY_MS, Math.max(MIN_FINAL_EXPIRY_DELTA_MS, coolDeadline - t0 + COOLING_HOLD_MARGIN_MS)), udtTypeScript: this.udtOf(a) })
      : kind === "hold"
      ? holdInvoiceParams({ paymentHash: hash, amount, description, expirySec: holdSeconds, finalExpiryDeltaMs: HOLD_FINAL_EXPIRY_DELTA_MS, udtTypeScript: this.udtOf(a) })
      : await chainInvoiceParams({ preimage: normalPreimage!, expectedPaymentHash: hash, amount, description, expirySec: NORMAL_INVOICE_EXPIRY_S, udtTypeScript: this.udtOf(a) });
    // Burn the hash before calling the node: if the RPC succeeds but we crash, we must never reuse it.
    // (v2 holds use fresh random hashes and burn no chain slot.)
    if (plan.hashIndex >= 0) a.chain = markIssued(a.chain, plan);
    await this.store.save();
    const r = await this.fiber.newInvoice(params);
    if (r.invoice.data.payment_hash.toLowerCase() !== hash) throw new ApiError("hash_mismatch", "node returned a different payment hash");
    const t = Date.now();
    const rec: InvoiceRec = cooling
      ? {
          paymentHash: hash, invoiceAddress: r.invoice_address, kind: "hold", cooling: true, units: plan.units, hashIndex: plan.hashIndex, ...(holdPreimageEnc ? { holdPreimageEnc } : {}),
          preimageIndex: plan.preimageIndex, amount: amount.toString(), state: "Open", createdAt: new Date(t).toISOString(),
          expiresAt: new Date(coolDeadline).toISOString(), holdDeadline: new Date(coolDeadline).toISOString(),
        }
      : {
          paymentHash: hash, invoiceAddress: r.invoice_address, kind, units: plan.units, hashIndex: plan.hashIndex, ...(holdPreimageEnc ? { holdPreimageEnc } : {}), ...(nonce ? { nonce } : {}),
          preimageIndex: plan.preimageIndex, amount: amount.toString(), state: "Open", createdAt: new Date(t).toISOString(),
          expiresAt: new Date(t + (kind === "hold" ? holdSeconds : NORMAL_INVOICE_EXPIRY_S) * 1000).toISOString(),
          ...(kind === "hold" ? { holdDeadline: new Date(t + holdSeconds * 1000).toISOString() } : {}),
        };
    a.invoices.push(rec);
    await this.store.save();
    return {
      invoice: r.invoice_address, payment_hash: hash, amount: rec.amount, units: plan.units, kind: rec.kind, link_index: plan.preimageIndex, ...(nonce ? { nonce } : {}),
      expires_at: rec.expiresAt, hold_deadline: rec.holdDeadline, network: "testnet",
      ...(cooling ? { cooling_off: true, cooling_off_ends_at: new Date(this.coolingEnd(a)).toISOString() } : {}),
    };
  }

  /**
   * Lender: what could go wrong in our channels (C26, C32). 125 payments in flight is Fiber's ceiling, not usable room:
   * what matters is which way the money sits and how close a held payment is to the point where nodes force-close.
   */
  async channelRisk() {
    const { channels } = await this.fiber.listChannels({});
    const t = Date.now(), HOUR = 3_600_000, GUARD = MIN_FINAL_EXPIRY_DELTA_MS;
    const open = channels.filter((c) => /^channel_?ready$/i.test(channelStateName(c.state))).map((c) => {
      const live = c.pending_tlcs.filter((x) => !/RemoveAckConfirmed|RemovedConfirmed/.test(JSON.stringify(x.status)));
      const value = live.reduce((s, x) => s + BigInt(x.amount), 0n), soonest = live.length ? Math.min(...live.map((x) => Number(BigInt(x.expiry)))) : null;
      const token = !!c.funding_udt_type_script, can_send = BigInt(c.local_balance), can_receive = BigInt(c.remote_balance), total = can_send + can_receive;
      const warnings: string[] = [];
      if (c.enabled === false) warnings.push("the channel is switched off");
      if (total > 0n && can_receive * 10n < total) warnings.push("little room left to receive payments");
      if (total > 0n && can_send * 20n < total) warnings.push("little money on our side for refunds and rebates");
      if (soonest !== null && soonest - t < GUARD + 12 * HOUR) warnings.push(soonest - t < GUARD + HOUR ? "a held payment is about to expire: settle or give it back now" : "a held payment expires soon");
      if (live.length > 60) warnings.push("many payments are held at once");
      return { channel_id: c.channel_id, currency: token ? "tNGN" : "CKB", can_receive: can_receive.toString(), can_send: can_send.toString(), held_payments: live.length, held_ceiling: 125, held_value: value.toString(),
        soonest_expiry: soonest ? new Date(soonest).toISOString() : null, warnings };
    });
    const undecided = this.store.all().flatMap((a) => a.invoices.filter((x) => x.kind === "hold" && x.state === "Received").map((x) => ({ agreement_id: a.id, day: x.preimageIndex, amount: x.amount, currency: a.currency ?? "CKB", decide_by: x.holdDeadline ?? null })));
    return { checked_at: now(), channels: open, undecided_holds: undecided.sort((x, y) => (x.decide_by ?? "").localeCompare(y.decide_by ?? "")),
      policy: { hold_decision_hours_max: 24, payment_expiry_hours: HOLD_FINAL_EXPIRY_DELTA_MS / HOUR, force_close_margin_minutes: GUARD / 60_000 } };
  }

  private findHold(a: AgreementRec, day: number) {
    const h = a.invoices.find((x) => x.kind === "hold" && x.preimageIndex === day && x.state === "Received");
    if (!h) throw new ApiError("not_found", `no received hold for day ${day}`, { day });
    return h;
  }

  /** Amount of the received hold for `day` (for caps/audit); throws not_found like settle/cancel. */
  holdAmount(id: string, day: number) { return BigInt(this.findHold(this.must(id), day).amount); }

  async settleHold(id: string, day: number) {
    const a = this.must(id);
    const h = this.findHold(a, day);
    // Cooling-off holds settle in chain order: every earlier held link first.
    if (h.cooling) {
      for (const x of this.coolingHolds(a).filter((x) => x.preimageIndex < day)) await this.settleOne(a, x);
    }
    return this.settleOne(a, h);
  }

  private async settleOne(a: AgreementRec, h: InvoiceRec) {
    const day = h.preimageIndex;
    if (h.holdDeadline && Date.parse(h.holdDeadline) < Date.now()) throw new ApiError("hold_expired", "hold deadline passed; it is being refunded");
    const pre = h.holdPreimageEnc ? (this.store.decryptSeed(h.holdPreimageEnc) as Hex32) : await linkAt(this.seed(a), a.id, a.n, h.preimageIndex, this.ver(a));
    await this.fiber.settleInvoice(h.paymentHash, pre);
    await this.waitInvoice(a, h, ["Paid"]);
    return { day, payment_hash: h.paymentHash, state: h.state, units_paid: a.chain.last, units_credited: this.unitsCredited(a) };
  }

  async cancelHold(id: string, day: number, reason = "lender_cancel") {
    const a = this.must(id);
    const h = this.findHold(a, day);
    // A later cooling-off link would reveal this one, so cancelling a cooling-off hold cancels every later one too.
    if (h.cooling) for (const x of this.coolingHolds(a).filter((x) => x.preimageIndex > day).reverse()) await this.cancelReceivedHold(a, x, reason);
    await this.cancelReceivedHold(a, h, reason);
    return { day, payment_hash: h.paymentHash, state: h.state, refund: "automatic (held payment released back to buyer)" };
  }

  private async cancelReceivedHold(a: AgreementRec, h: InvoiceRec, reason: string) {
    const r = await this.fiber.cancelInvoice(h.paymentHash);
    this.close(h, r.status === "Cancelled" ? "Cancelled" : (r.status as InvoiceRec["state"]), reason);
    a.refunds.push({ kind: "hold_cancel", paymentHash: h.paymentHash, amount: h.amount, reason, status: "released", at: now() });
    await this.store.save();
    this.emit(reason === "hold_expired" ? "hold.expired" : "hold.cancelled", a, { day: h.preimageIndex, payment_hash: h.paymentHash, amount: h.amount, reason });
  }

  async requestReturn(id: string, reason: string, refundUnitsIn?: number) {
    const a = this.must(id);
    const inWindow = this.inCooling(a);
    // After the window: units paid minus fair use (one unit per day used), unless a count is given.
    const fairUse = Math.max(0, Math.ceil((Date.now() - Date.parse(a.acceptance?.at ?? a.createdAt)) / DAY_MS));
    const refundUnits = refundUnitsIn ?? (inWindow ? 0 : Math.max(0, a.chain.last - fairUse));
    {
      const paid = a.receipts.reduce((s, r) => s + BigInt(r.amount), 0n);
      const already = a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").reduce((s, r) => s + BigInt(r.amount), 0n);
      if (refundUnits > 0 && priceFor(refundUnits, BigInt(a.unitPrice)) > paid - already)
        throw new ApiError("limit_exceeded", "refund exceeds amount paid", { paid: (paid - already).toString() });
    }
    if (a.returnedAt) throw new ApiError("invalid_input", "already returned", { returned_at: a.returnedAt });
    await this.retireOpen(a);
    const cancelled: Hex32[] = [];
    for (const h of a.invoices.filter((x) => x.kind === "hold" && x.state === "Received").sort((x, y) => y.preimageIndex - x.preimageIndex)) {
      await this.cancelReceivedHold(a, h, `return:${reason}`);
      cancelled.push(h.paymentHash);
    }
    const ret = { id: randomUUID(), reason, requestedAt: now(), holdsCancelled: cancelled, refundAmount: "0", status: "processed" } as AgreementRec["returns"][number];
    if (refundUnits > 0) {
      const amount = priceFor(refundUnits, BigInt(a.unitPrice));
      const paid = a.receipts.reduce((s, r) => s + BigInt(r.amount), 0n);
      const already = a.refunds.filter((r) => r.kind === "keysend" && r.status === "Success").reduce((s, r) => s + BigInt(r.amount), 0n);
      if (amount > paid - already) throw new ApiError("limit_exceeded", "refund exceeds amount paid", { paid: (paid - already).toString() });
      if (!a.buyerPubkey) throw new ApiError("invalid_input", "buyer Fiber node not registered yet (POST /agreements/{id}/node)");
      const k = await this.keysendToBuyer(a, amount, `return:${reason}`);
      a.refunds.push({ kind: "keysend", paymentHash: k.paymentHash, amount: amount.toString(), reason: `return:${reason}`, status: k.status, at: now(), customRecords: k.records, units: refundUnits });
      ret.refundPaymentHash = k.paymentHash;
      ret.refundAmount = amount.toString();
      ret.status = k.status === "Success" ? "refunded" : `refund_${k.status.toLowerCase()}`;
    }
    a.returns.push(ret);
    a.returnedAt = now();
    await this.store.save();
    // Product returned: access ends now, and the ledger no longer credits refunded units.
    await this.issueCredential(a, `returned: ${reason}`, { endNow: true });
    this.emit("return.requested", a, { return_id: ret.id, reason, refund_amount: ret.refundAmount, holds_cancelled: cancelled.length, status: ret.status });
    const w = await this.chainWrite("return", {
      agreement_id: a.id, return_id: ret.id, reason, refund_amount: ret.refundAmount, refund_payment_hash: ret.refundPaymentHash ?? null,
      holds_cancelled: cancelled.length, at: ret.requestedAt,
    });
    ret.txHash = w.txHash;
    await this.store.save();
    const t = a.onchain.title;
    return {
      ...ret, in_cooling_off: inWindow, fair_use_units: inWindow ? 0 : Math.min(fairUse, a.chain.last),
      deposit: t && !t.releaseTx ? "release needs the buyer's signature: GET then POST /agreements/{id}/return/release" : t?.releaseTx ? "already released" : "no deposit cell",
    };
  }

  /**
   * Agreed return (titlo-lock path b): build the co-signed tx that sends the deposit to the buyer and the title Spore
   * back to the lender. The lender first funds a small cell to the buyer's lock (JoyID accounts usually hold none)
   * and reserves a lender cell; both go in as inputs so both locks sign.
   */
  async returnReleaseTx(id: string) {
    const a = this.must(id);
    const t = a.onchain.title;
    if (!a.returnedAt) throw new ApiError("invalid_input", "no return recorded for this agreement");
    if (!t || t.releaseTx) throw new ApiError("invalid_input", "no deposit cell under titlo-lock");
    if (t.returnRelease?.txHash) return { already: true, tx_hash: t.returnRelease.txHash };
    if (!a.buyerAddress || !this.lockFor(a)) throw new ApiError("invalid_input", "buyer address or titlo-lock unknown");
    const buyerLock = (await ccc.Address.fromString(a.buyerAddress, this.ckb.client)).script;
    return this.chainTask("return release", async () => {
      const rr = (t.returnRelease ??= {});
      if (!rr.buyerCell) {
        const lenderLock = (await this.ckb.getRecommendedAddressObj()).script;
        const fund = ccc.Transaction.from({
          outputs: [{ lock: buyerLock, capacity: 100n * 100_000_000n }, { lock: lenderLock, capacity: 250n * 100_000_000n }],
          // the lender cell carries data so ordinary capacity collection never spends it before the buyer signs
          outputsData: ["0x", ccc.hexFrom(ccc.bytesFrom("titlo-return", "utf8"))],
        });
        await fund.completeInputsByCapacity(this.ckb);
        await fund.completeFeeBy(this.ckb);
        const h = await this.ckb.sendTransaction(fund);
        await waitCommitted(this.ckb.client, h, 300_000);
        rr.fundTx = h;
        rr.buyerCell = { txHash: h, index: 0 };
        await this.store.save();
      }
      const tx = await buildCoRelease(this.ckb, {
        deployment: this.lockFor(a)!, sporeId: t.sporeId, depositOutPoint: t.depositOutPoint, buyerLock,
        buyerCell: rr.buyerCell, lenderCell: { txHash: rr.fundTx!, index: 1 },
      });
      rr.fingerprint = coReleaseFingerprint(tx);
      await this.store.save();
      return {
        tx: JSON.parse(tx.stringify()), fund_tx: rr.fundTx, network: "testnet",
        summary: { deposit_to: a.buyerAddress, title_spore_to: "lender (product returned)", buyer_cell_returned: "100 CKB (testnet) back to the buyer" },
      };
    });
  }

  /** Buyer-signed co-release tx: check it is the one we built, add the lender's signature, broadcast. */
  async submitReturnRelease(id: string, txLike: unknown) {
    const a = this.must(id);
    const rr = a.onchain.title?.returnRelease;
    if (!rr?.fingerprint) throw new ApiError("invalid_input", "request the release transaction first");
    if (rr.txHash) return { already: true, tx_hash: rr.txHash };
    let tx: ccc.Transaction;
    try { tx = ccc.Transaction.from(txLike as ccc.TransactionLike); } catch { throw new ApiError("invalid_input", "not a transaction"); }
    if (coReleaseFingerprint(tx) !== rr.fingerprint) throw new ApiError("invalid_input", "the transaction's inputs or outputs were changed");
    const signed = await this.ckb.signOnlyTransaction(tx);
    let h: string;
    try { h = await this.ckb.client.sendTransaction(signed); }
    catch (e) { throw new ApiError("invalid_input", `CKB rejected the transaction: ${(e as Error).message.slice(0, 300)}`); }
    await waitCommitted(this.ckb.client, h, 300_000);
    rr.txHash = h;
    rr.at = now();
    await this.store.save();
    this.emit("title.released", a, { mode: "return", tx: h, deposit_to: a.buyerAddress, title_to: "lender" });
    return { tx_hash: h, explorer: `${EXPLORER}${h}` };
  }

  /** Keysend to the buyer's registered Fiber node with Titlo custom_records; waits up to 60 s for a final status. */
  private async keysendToBuyer(a: AgreementRec, amount: bigint, tag: string) {
    if (!a.buyerPubkey) throw new ApiError("invalid_input", "buyer Fiber node not registered yet (POST /agreements/{id}/node)");
    // C23: 1 = agreement id, 2 = event type, 3 = receipt sequence (u64, big-endian), 4 = reason code.
    const [event, reason = ""] = tag.split(/:(.*)/s);
    const records: Record<Hex, Hex> = { "0x1": a.id, "0x2": hexUtf8(event === "return" ? "refund" : event!), "0x3": `0x${((a.log?.length ?? 0) + 1).toString(16).padStart(16, "0")}`, "0x4": hexUtf8(reason.slice(0, 64)) };
    const udt = this.udtOf(a);
    // Routing-fee cap: 0.1 CKB, or 5 tNGN for token payments.
    const maxFee = udt ? 500n : MAX_FEE;
    const s = await this.fiber.sendPayment({ target_pubkey: a.buyerPubkey, amount: `0x${amount.toString(16)}`, keysend: true, custom_records: records, timeout: "0x3c", max_fee_amount: `0x${maxFee.toString(16)}`, ...(udt ? { udt_type_script: udt } : {}) });
    let p = s;
    for (let i = 0; i < 60 && (p.status === "Created" || p.status === "Inflight"); i++) {
      await new Promise((r) => setTimeout(r, 1000));
      p = await this.fiber.getPayment(s.payment_hash);
    }
    return { paymentHash: s.payment_hash as Hex32, status: p.status as string, records };
  }

  /** Lender rebate to the buyer by keysend (caps + audit are applied by the caller, see audit.ts). */
  async sendRebate(id: string, amount: bigint, reason: string) {
    const a = this.must(id);
    if (amount <= 0n) throw new ApiError("invalid_input", "amount must be > 0");
    const k = await this.keysendToBuyer(a, amount, `rebate:${reason}`);
    const rec = { kind: "rebate" as const, paymentHash: k.paymentHash, amount: amount.toString(), reason: `rebate:${reason}`, status: k.status, at: now(), customRecords: k.records };
    a.refunds.push(rec);
    await this.store.save();
    if (k.status !== "Success") throw new ApiError("fiber_error", `rebate payment ${k.status}`, { payment_hash: k.paymentHash });
    return { agreement_id: a.id, amount: rec.amount, payment_hash: k.paymentHash, status: k.status, reason };
  }

  /** Expected 1 unit per day from acceptance (or creation), net of grace days. */
  arrearsOf(a: AgreementRec, at = Date.now()) {
    const start = Date.parse(a.acceptance?.at ?? a.createdAt);
    const days = Math.max(0, Math.floor((at - start) / 86_400_000) + 1);
    const grace = (a.grace ?? []).reduce((s, g) => s + g.days, 0);
    const due = Math.min(a.n, Math.max(0, days - grace));
    const units = Math.max(0, due - this.planBase(a).last); // days already paid but held in cooling-off are not arrears
    return { units_due: due, units_paid: a.chain.last, arrears_units: units, arrears_amount: (BigInt(units) * BigInt(a.unitPrice)).toString(), since: new Date(start).toISOString(), grace_days: grace };
  }
  listArrears(minUnits = 1) {
    return this.store.all()
      .filter((a) => a.chain.last < a.n && a.acceptance && !a.returnedAt)
      .map((a) => ({ agreement_id: a.id, asset_type: a.assetType, asset: a.assetDescription, buyer_address: a.buyerAddress ?? null, ...this.arrearsOf(a) }))
      .filter((x) => x.arrears_units >= minUnits)
      .sort((x, y) => y.arrears_units - x.arrears_units);
  }

  /** Investor/portfolio export with proofs: every receipt is checkable via POST /verify/chain or /verify. */
  portfolio() {
    const rows = this.store.all().map((a) => {
      const st = this.status(a.id);
      return {
        agreement_id: a.id, currency: a.currency ?? "CKB", asset_type: a.assetType, asset: a.assetDescription, created_at: a.createdAt, accepted: !!a.acceptance,
        n: a.n, unit_price: a.unitPrice, hp_price: a.hpPrice, deposit: a.deposit, units_paid: st.units_paid, total_paid: st.total_paid,
        remaining: st.remaining, protected: st.protected, completed: a.chain.last >= a.n, arrears_units: this.arrearsOf(a).arrears_units,
        x0: a.x0, agreement_tx: a.onchain.agreementTx ?? null, protected_tx: a.onchain.protectedTx ?? null,
        title_spore: a.onchain.title?.sporeId ?? null, title_release_tx: a.onchain.title?.releaseTx ?? null,
        refunded: st.refunded, recovery_pending: st.recovery_pending, units_credited: st.units_credited, returned_at: a.returnedAt ?? null, demo: !!a.demo,
        holds_pending: st.holds_pending, refused_attempts: a.tenders.length, grace_days_used: this.graceUsed(a), grace_requests: (a.graceRequests ?? []).filter((g) => g.status === "pending").map((g) => ({ id: g.id, days: g.days, reason: g.reason, at: g.at })), disputes: a.disputes?.length ?? 0,
        latest_receipt: a.receipts.length ? (() => { const r = a.receipts.reduce((m, x) => (x.j > m.j ? x : m)); return { j: r.j, link: r.link }; })() : null,
      };
    });
    return { generated_at: now(), network: "testnet", currency: "per agreement: CKB rows in shannons, tNGN rows in base units (100 = 1 tNGN)", count: rows.length,
      verify: "POST /api/v1/verify/chain {agreement_tx, link, j} checks latest_receipt against x0 on CKB testnet", agreements: rows };
  }

  async recordTender(id: string, amount: bigint, method: string, note?: string) {
    const a = this.must(id);
    if (a.demo && a.tenders.length >= DEMO_TENDERS_MAX) throw new ApiError("limit_exceeded", `a demo agreement can record ${DEMO_TENDERS_MAX} tenders`);
    const at = now();
    const body = JSON.stringify({ agreement_id: a.id, amount: amount.toString(), method, note: note ?? null, at });
    const recordHash = bytesToHex(await sha256Bytes(new TextEncoder().encode(body)));
    const t: AgreementRec["tenders"][number] = { id: randomUUID(), amount: amount.toString(), method, ...(note ? { note } : {}), at, recordHash };
    a.tenders.push(t);
    await this.store.save();
    const w = await this.chainWrite("tender", { agreement_id: a.id, tender_id: t.id, amount: t.amount, method, at, record_hash: recordHash });
    t.txHash = w.txHash;
    await this.store.save();
    this.emit("attempt.recorded", a, { attempt_id: t.id, amount: t.amount, method, tx: w.txHash });
    return { ...t, canonical: body, explorer: w.explorer };
  }

  /** Public base URL used in share links. */
  publicBase = "https://titlo.xyz";

  /**
   * Hire-Purchase Act statement (testnet), signed by the lender's CKB key: s.6 (paid / due and unpaid / to become payable),
   * s.9 (paid or tendered vs threshold) and s.9(2) (sum recoverable). Computed in packages/core/src/statements.ts.
   */
  async statement(id: string) {
    const a = this.must(id);
    const input = this.statementInput(a);
    const big = (v: unknown): unknown => typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(big) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, big(x)])) : v;
    const body = big({
      title: isMotor(a) ? "Statement under the Hire-Purchase Act (Cap H4) s.6, with s.9 status — testnet" : "Statement of payments — testnet",
      act: isMotor(a) ? "Section 1 covers motor vehicles at any price." : `${NOT_COVERED} The s9 figures only show how much of the price is paid.`,
      generated_at: now(),
      network: "testnet",
      ...this.currencyOf(a),
      agreement: {
        id: a.id, asset_type: a.assetType, asset_description: a.assetDescription, created_at: a.createdAt,
        cash_price: a.cashPrice, hp_price: a.hpPrice, deposit: a.deposit, instalments: a.n, instalment_amount: a.unitPrice,
        cost_of_credit: (BigInt(a.hpPrice) - BigInt(a.cashPrice)).toString(), x0: a.x0,
        buyer_accepted_at: a.acceptance?.at ?? null, buyer_address: a.buyerAddress ?? null,
        lender_pubkey: a.lenderCkbPubkey, agreement_tx: a.onchain.agreementTx ?? null,
      },
      s6: s6Statement(input),
      // Refused attempts are evidence, not payment (C9): the status is worked out from receipts only.
      s9: s9Status({ ...input, tenders: [] }),
      s9_2: s92Refund({ ...input, tenders: [] }),
      evidence: {
        receipts: a.receipts.map((r) => ({ j: r.j, units: r.units, amount: r.amount, paid_at: r.paidAt, payment_hash: r.paymentHash, receipt: r.link })),
        refunds: a.refunds.map((r) => ({ kind: r.kind, amount: r.amount, reason: r.reason, status: r.status, at: r.at, payment_hash: r.paymentHash })),
        returns: a.returns.map((r) => ({ id: r.id, reason: r.reason, refund_amount: r.refundAmount, status: r.status, at: r.requestedAt, tx: r.txHash ?? null })),
        tenders: a.tenders.map((t) => ({ id: t.id, amount: t.amount, method: t.method, at: t.at, record_hash: t.recordHash, tx: t.txHash ?? null })),
        anchors: a.onchain.anchors.map((x) => ({ j: x.j, tx: x.txHash })),
        protected_tx: a.onchain.protectedTx ?? null,
      },
      notes: [
        "Each credited link is a hash-chain value; anyone the buyer shares it with can check it against x0 in the agreement record on CKB testnet (/verify).",
        "Units: paid = settled payments; refunded = settled units later refunded; credited = paid - refunded (ownership progress).",
        "A statement of account computed from the ledger and signed by the lender's CKB key (prefix titlo-statement-v1:; check with POST /api/v1/statements/verify). It is not by itself a statutory notice under the Hire-Purchase Act.",
        "Sections 1, 2, 6 and 9 were compared with the published text of the Act, not by a lawyer. Section 9 has exceptions: after three unpaid instalments the owner may store a motor vehicle until the court decides (9(5)), and it does not apply if the buyer ended the agreement (9(3)). Tender entries are the buyer's own declarations. Not legal advice. Testnet only. No real money.",
      ],
    }) as Record<string, unknown>;
    return signStatement(this.ckb, body);
  }

  /** Public, verifiable history: one /verify link per receipt (no secrets; receipts are the buyer's to share). */
  share(id: string) {
    const a = this.must(id);
    const tx = a.onchain.agreementTx;
    return {
      agreement_id: a.id, agreement_tx: tx ?? null,
      contract_url: `${this.publicBase}/a/${a.id}`,
      receipts: a.receipts.map((r) => {
        const an = a.onchain.anchors.find((x) => x.j === r.j);
        const q = tx ? new URLSearchParams({ a: tx, j: String(r.j), x: r.link, ...(an ? { an: an.txHash, s: an.salt } : {}) }) : null;
        return { j: r.j, amount: r.amount, paid_at: r.paidAt, verify_url: q ? `${this.publicBase}/verify?${q}` : null };
      }),
      note: tx ? "Each link verifies in the browser against CKB testnet." : "Agreement not yet recorded on CKB (buyer has not accepted); links unavailable.",
    };
  }

  receipts(id: string) {
    const a = this.must(id);
    return a.receipts.map((r) => ({ ...r, agreementTx: a.onchain.agreementTx ?? null, anchor: a.onchain.anchors.find((x) => x.j === r.j) ?? null }));
  }

  /** Anchor the latest revealed link: commitment = SHA256(x_j || salt). */
  async anchor(id: string) {
    const a = this.must(id);
    const j = a.chain.last;
    if (j < 1) throw new ApiError("invalid_input", "nothing paid yet to anchor");
    const existing = a.onchain.anchors.find((x) => x.j === j);
    if (existing) return existing;
    const link = await linkAt(this.seed(a), a.id, a.n, j, this.ver(a));
    const salt = bytesToHex(randomBytes(32));
    const commitment = this.ver(a) === 2 ? await anchorCommitment(link, salt, 2) : await commit(link, salt);
    const w = await this.chainWrite("anchor", { agreement_id: a.id, j, commitment });
    const rec = { j, salt, commitment, txHash: w.txHash, at: now() };
    a.onchain.anchors.push(rec);
    await this.store.save();
    return { ...rec, explorer: w.explorer };
  }

  /** Write the Protected record once total paid crosses the threshold (build spec 6.3). Idempotent. */
  private async maybeProtect(a: AgreementRec) {
    if (a.onchain.protectedTx || a.chain.last < 1 || !this.status(a.id).protected_by_receipts) return;
    const j = a.chain.last;
    // The receipt stays private (C30): only a salted commitment and the lender-signed reconciled figure go on CKB.
    const salt = bytesToHex(randomBytes(32)) as Hex32, link = await linkAt(this.seed(a), a.id, a.n, j, this.ver(a));
    const commitment = this.ver(a) === 2 ? await anchorCommitment(link, salt, 2) : await commit(link, salt);
    const w = await this.chainWrite("protected", { agreement_id: a.id, j, commitment, units_credited: this.unitsCredited(a), terms: TERMS_VERSION, at: now(), threshold: `${a.threshold.num}/${a.threshold.den}` });
    a.onchain.protectedTx = w.txHash; a.onchain.protectedSalt = salt;
    await this.store.save();
    this.emit("protected.reached", a, { j, threshold: `${a.threshold.num}/${a.threshold.den}`, protected_tx: w.txHash });
  }

  onchain(id: string) {
    const a = this.must(id);
    return {
      agreement_tx: a.onchain.agreementTx ?? null, protected_tx: a.onchain.protectedTx ?? null,
      title: a.onchain.title ? { spore_id: a.onchain.title.sporeId, mint_tx: a.onchain.title.mintTx, deposit_shannons: a.onchain.title.depositShannons, deposit_tngn_units: a.onchain.title.depositUdt ?? null,
        held_by: a.onchain.title.releaseTx ? "buyer" : "titlo-lock", release_tx: a.onchain.title.releaseTx ?? null, released_at: a.onchain.title.releasedAt ?? null,
        lock_version: a.onchain.title.lockVersion ?? this.ver(a), deposit_out_point: a.onchain.title.depositOutPoint, lock_code_hash: this.lockFor(a)?.codeHash ?? null, lock_code_tx: this.lockFor(a)?.txHash ?? null } : null,
      anchors: a.onchain.anchors.map(({ salt: _private, ...x }) => x), tenders: a.tenders.map((t) => ({ id: t.id, tx: t.txHash ?? null })),
      returns: a.returns.map((r) => ({ id: r.id, tx: r.txHash ?? null })), explorer_base: "https://testnet.explorer.nervos.org/transaction/",
    };
  }

  /**
   * Chain-only verification: reads the agreement cell from CKB (not from this API's store),
   * checks the lender signature, then checks the receipt link against the on-chain x0 and optional anchors.
   */
  /** Chain-only verification (shared with the browser verifier): see @titlo/ckb verifyReceipt. */
  async verifyOnchain(i: { agreementTx: string; link: Hex32; j: number; anchors?: { tx: string; salt: Hex32 }[]; protectedTx?: string; protectedSalt?: string }) {
    try { return await verifyReceipt(this.ckb.client, i); }
    catch (e) {
      if (e instanceof VerifyError) throw new ApiError(e.code, e.message);
      throw e;
    }
  }

  /**
   * Grace request (build spec §6.4/§6.5): the lender backend issues a day pass signed with the lender's CKB key.
   * Policy (testnet demo): 1-3 days per pass, at most GRACE_DAYS_MAX grace days per agreement, only while not completed.
   */
  async requestGrace(id: string, days: number, reason: string) {
    const a = this.must(id);
    if (!a.acceptance) throw new ApiError("invalid_input", "accept the agreement first");
    if (a.chain.last >= a.n || a.returnedAt) throw new ApiError("invalid_input", "this agreement has ended; no grace needed");
    const reqs = (a.graceRequests ??= []);
    if (reqs.some((g) => g.status === "pending")) throw new ApiError("invalid_input", "a grace request is already waiting for the lender");
    if (reqs.length >= 10) throw new ApiError("limit_exceeded", "too many grace requests for this agreement");
    const used = this.graceUsed(a);
    if (used + days > GRACE_DAYS_MAX) throw new ApiError("limit_exceeded", `grace limit is ${GRACE_DAYS_MAX} days per agreement`, { used });
    const g = { id: randomUUID(), days, reason: reason.slice(0, 120), at: now(), status: "pending" as const };
    reqs.push(g);
    await this.store.save();
    this.emit("grace.requested", a, { request_id: g.id, days, reason: g.reason });
    return { request_id: g.id, status: g.status, days, grace_days_used: used, grace_days_max: GRACE_DAYS_MAX, note: "Sent to the lender. If approved, a signed day pass appears in GET /agreements/{id}/passes." };
  }
  private graceUsed(a: AgreementRec) { return (a.grace ?? []).reduce((s, g) => s + g.days, 0); }

  /** Lender: approve (signs the day pass) or decline a grace request. */
  async decideGrace(id: string, requestId: string, approve: boolean) {
    const a = this.must(id);
    const g = a.graceRequests?.find((x) => x.id === requestId);
    if (!g) throw new ApiError("not_found", "grace request not found");
    if (g.status !== "pending") throw new ApiError("invalid_input", `already ${g.status}`);
    if (approve) {
      if (this.graceUsed(a) + g.days > GRACE_DAYS_MAX) throw new ApiError("limit_exceeded", `grace limit is ${GRACE_DAYS_MAX} days per agreement`);
      const from = Date.now();
      const pass = await signDayPass(this.ckb, { agreement_id: a.id, pass_id: randomUUID(), days: g.days, valid_from: from, valid_until: from + g.days * DAY_MS, reason: g.reason });
      (a.grace ??= []).push({ passId: pass.pass_id, days: g.days, reason: g.reason, at: now() });
      g.pass = pass;
    }
    g.status = approve ? "approved" : "declined";
    g.decidedAt = now();
    await this.store.save();
    this.emit("grace.decided", a, { request_id: g.id, status: g.status, days: g.days });
    return { request_id: g.id, status: g.status, days: g.days, grace_days_used: this.graceUsed(a), grace_days_max: GRACE_DAYS_MAX };
  }

  /** Demo visitor's lender-side key: one agreement, tiny caps. */
  demoLenderKey(token: string): LenderKey | undefined {
    if (!/^[0-9a-f]{48}$/.test(token)) return undefined;
    const h = tokenHash(token);
    const a = this.store.all().find((x) => x.demo && x.lenderTokenHash === h);
    return a && { id: `demo:${a.id.slice(0, 12)}`, token: "", only: a.id, caps: { rebatePerCall: 10_000n, rebatePerDay: 10_000n, holdActionsPerDay: 20 } };
  }

  private fmt(a: AgreementRec, v: bigint | string) {
    const c = this.currencyOf(a), x = BigInt(v), d = 10n ** BigInt(c.decimals);
    const f = (x % d).toString().padStart(c.decimals, "0"), whole = (x / d).toLocaleString("en-US");
    return a.currency === "tNGN" ? `${whole}.${f} tNGN (testnet)` : `${whole}${x % d ? "." + f.replace(/0+$/, "") : ""} CKB (testnet)`;
  }

  async packFacts(id: string): Promise<PackFacts> {
    const a = this.must(id), st = this.status(id), i = this.statementInput(a), s6 = s6Statement(i), s9 = s9Status({ ...i, tenders: [] });
    const m = (v: bigint | string) => this.fmt(a, v), log = await this.syncLog(a);
    return {
      motor: isMotor(a), id: a.id, asset: a.assetDescription, hp: m(a.hpPrice), cash: m(a.cashPrice), deposit: m(a.deposit), paid: m(s9.paid), instalments: m(st.instalments_paid), refunded: m(st.refunded), remaining: m(st.remaining),
      pct: String(s9.percent_of_hp_price), threshold: st.threshold, thresholdAmount: m(s9.threshold_amount), shortfall: m(s9.shortfall), protected: st.protected,
      attempts: a.tenders.map((t) => ({ at: t.at, amount: m(t.amount), method: t.method, tx: t.txHash ?? null })),
      due: { count: s6.b_due_and_unpaid.count, total: m(s6.b_due_and_unpaid.total) }, future: { count: s6.c_to_become_payable.count, total: m(s6.c_to_become_payable.total) },
      unitsPaid: st.units_credited, n: a.n, agreementTx: a.onchain.agreementTx ?? null, protectedTx: a.onchain.protectedTx ?? null,
      receipts: a.receipts.map((r) => ({ day: r.j, amount: m(r.amount), at: r.paidAt, hash: r.paymentHash })), logHead: log.length ? await receiptHash(log[log.length - 1]!) : null, logCount: log.length, at: now(),
    };
  }
  async rightsPack(id: string, language: Lang) {
    const a = this.must(id);
    if (!a.acceptance) throw new ApiError("invalid_input", "accept the agreement first");
    const f = await this.packFacts(id);
    return { agreement_id: id, language, language_name: LANG_NAME[language], network: "testnet", protected: f.protected, documents: buildPack(f, language), notes: PACK_NOTES, disputes: (a.disputes ?? []).map((d) => ({ ...d })) };
  }
  /** Buyer opens a dispute: the reason stays private, a salted hash of it goes on CKB. */
  async openDispute(id: string, reason: string) {
    const a = this.must(id);
    if (!a.acceptance) throw new ApiError("invalid_input", "accept the agreement first");
    const ds = (a.disputes ??= []);
    if (ds.length >= (a.demo ? 1 : 5)) throw new ApiError("limit_exceeded", "a dispute is already recorded for this agreement");
    const at = now(), salt = randomBytes(32).toString("hex"), body = JSON.stringify({ agreement_id: a.id, reason, at, salt });
    const d: NonNullable<AgreementRec["disputes"]>[number] = { id: randomUUID(), reason, at, recordHash: bytesToHex(await sha256Bytes(new TextEncoder().encode(body))) as Hex32 };
    ds.push(d);
    await this.store.save();
    const w = await this.chainWrite("dispute", { agreement_id: a.id, dispute_id: d.id, at, record_hash: d.recordHash });
    d.txHash = w.txHash;
    await this.store.save();
    this.emit("dispute.opened", a, { dispute_id: d.id, tx: w.txHash });
    return { ...d, canonical: body, explorer: w.explorer, note: "Keep 'canonical': it proves what the on-chain hash stands for." };
  }

  /** Facts the AI may word for a topic. All sums are done here. */
  async assistFacts(id: string, topic: Topic, i: { earnings?: bigint; costs?: bigint; days?: number; reason?: string }): Promise<Record<string, unknown>> {
    const a = this.must(id), f = await this.packFacts(id), st = this.status(id), ar = this.arrearsOf(a), m = (v: bigint | string) => this.fmt(a, v);
    const base = { asset: f.asset, money: "testnet money, no real value", hire_purchase_price: f.hp, cash_price: f.cash, extra_cost_of_instalments: m(BigInt(a.hpPrice) - BigInt(a.cashPrice)), deposit: f.deposit,
      daily_payment: m(a.unitPrice), days_paid: f.unitsPaid, days_total: f.n, paid_so_far: f.paid, percent_paid: f.pct, left_to_pay: f.remaining, protected_after: `${f.threshold} of the price`, protected_now: f.protected };
    const records = { instalments_paid: f.instalments, refunded: f.refunded, days_behind: ar.arrears_units, refused_payment_attempts: a.tenders.length, held_payments: st.holds_pending.length, grace_days_used: this.graceUsed(a) };
    if (topic === "explain_contract") return { ...base, last_payment: "the digital title record and the deposit are released to the buyer on CKB", digital_title: "evidence, not a legal vehicle registration" };
    if (topic === "balance") return { ...base, ...records };
    if (topic === "affordability") {
      if (i.earnings === undefined || i.costs === undefined) throw new ApiError("invalid_input", "earnings and costs per day are needed");
      const r = affordability({ unit: BigInt(a.unitPrice), arrearsUnits: ar.arrears_units, earnings: i.earnings, costs: i.costs });
      return { daily_payment: m(a.unitPrice), earnings_each_day: m(i.earnings), costs_each_day: m(i.costs), left_after_costs: r.left_each_day < 0n ? `minus ${m(-r.left_each_day)}` : m(r.left_each_day), payment_fits: r.fits,
        ...(r.fits ? { spare_each_day_after_payment: m(r.spare_each_day) } : { short_each_day: m(r.short_each_day) }), days_behind: ar.arrears_units, amount_behind: m(r.amount_behind),
        ...(r.days_to_catch_up === null ? {} : { days_to_catch_up_using_all_spare_money: r.days_to_catch_up }), grace_days_available: GRACE_DAYS_MAX - this.graceUsed(a) };
    }
    if (topic === "grace_request") return { asset: f.asset, days_asked: i.days ?? 1, days_paid: f.unitsPaid, days_total: f.n, said_by_user: i.reason ?? "a difficult week" };
    if (topic === "return_request") {
      const used = Math.max(0, Math.ceil((Date.now() - Date.parse(a.acceptance?.at ?? a.createdAt)) / DAY_MS));
      const held = this.coolingHolds(a).reduce((s, x) => s + BigInt(x.amount), 0n), cooling = this.inCooling(a), units = Math.max(0, a.chain.last - used);
      return { asset: f.asset, said_by_user: i.reason ?? "the product is faulty", in_cooling_off: cooling,
        ...(cooling ? { held_money_that_returns: m(held) } : { days_paid: a.chain.last, days_used: used, refund_asked: m(BigInt(units) * BigInt(a.unitPrice)), refund_is: "voluntary, paid by the lender" }), deposit: f.deposit };
    }
    return { ...base, ...records, returned: !!a.returnedAt, completed: st.completed, started: (a.acceptance?.at ?? a.createdAt).slice(0, 10), record: "lender-signed entries; agreement recorded on CKB testnet" };
  }

  /** The agreement written out as contract text, so the contract auditor can read a signed Titlo agreement too. */
  contractText(id: string) {
    const a = this.must(id), m = (v: bigint | string) => this.fmt(a, v).replace(" (testnet)", "");
    return `INSTALMENT AGREEMENT. 1. The goods are: ${a.assetDescription} (${a.assetType === "bike" ? "motorcycle" : a.assetType}). 2. The cash price is ${m(a.cashPrice)}. 3. The buyer shall pay a deposit of ${m(a.deposit)}. 4. The buyer shall then pay ${a.n} daily instalments of ${m(a.unitPrice)} each. 5. The total hire-purchase price is ${m(a.hpPrice)}. 6. After ${a.threshold.num}/${a.threshold.den} of the total price is paid, the lender shall not repossess the goods without a court order. 7. The buyer may request a signed statement of payments at any time. 8. After the last instalment the digital title record and the deposit are released to the buyer.`;
  }

  /** Summary figures for a shared history: no payment hashes, node ids or addresses. */
  private summary(a: AgreementRec) {
    const st = this.status(a.id);
    return { agreement_id: a.id, asset_type: a.assetType, ...this.currencyOf(a), units_credited: st.units_credited, units_total: a.n, total_paid: st.total_paid, refunded: st.refunded, remaining: st.remaining, percent_complete: st.percent_complete,
      protected: st.protected, threshold: st.threshold, completed: st.completed, returned: !!a.returnedAt, refused_attempts: a.tenders.length, days_behind: this.arrearsOf(a).arrears_units, started: a.acceptance?.at ?? null, agreement_tx: a.onchain.agreementTx ?? null, protected_tx: a.onchain.protectedTx ?? null };
  }
  /** Buyer consent: a link that expires and can be withdrawn. Summary by default; full adds receipts. */
  async createShare(id: string, scope: "summary" | "full", days: number) {
    const a = this.must(id);
    const token = randomBytes(24).toString("hex");
    const s = { id: randomUUID(), tokenHash: tokenHash(token), scope, at: now(), expiresAt: new Date(Date.now() + days * DAY_MS).toISOString() };
    a.shares = [...(a.shares ?? []).filter((x) => !x.revokedAt && Date.parse(x.expiresAt) > Date.now()).slice(-19), s];
    await this.store.save();
    return { share_id: s.id, scope, expires_at: s.expiresAt, url: `${this.publicBase}/shared#t=${token}`, ...(scope === "full" ? this.share(id) : { agreement_id: a.id }) };
  }
  shares(id: string) { return { shares: (this.must(id).shares ?? []).filter((x) => !x.revokedAt && Date.parse(x.expiresAt) > Date.now()).map(({ tokenHash: _t, ...x }) => x) }; }
  async revokeShare(id: string, shareId: string) {
    const s = this.must(id).shares?.find((x) => x.id === shareId);
    if (!s) throw new ApiError("not_found", "share link not found");
    s.revokedAt ??= now();
    await this.store.save();
    return { share_id: s.id, revoked: true };
  }
  async openShare(token: string) {
    const h = tokenHash(token);
    for (const a of this.store.all()) {
      const s = a.shares?.find((x) => x.tokenHash === h);
      if (!s) continue;
      if (s.revokedAt || Date.parse(s.expiresAt) < Date.now()) break;
      return { scope: s.scope, expires_at: s.expiresAt, network: "testnet", summary: this.summary(a), ...(s.scope === "full" ? { receipts: this.share(a.id).receipts, ...(await this.receiptLog(a.id)) } : {}) };
    }
    throw new ApiError("not_found", "this link has expired or was withdrawn by the buyer");
  }

  /** Union or scheme view: totals only, never a person or an agreement. */
  schemeSummary(scheme: string) {
    const all = this.store.all().filter((a) => a.acceptance && (a.schemeId === scheme || (scheme === DEMO_SCHEME && a.demo)));
    if (!all.length && scheme !== DEMO_SCHEME) throw new ApiError("not_found", "scheme not found");
    const st = all.map((a) => ({ a, s: this.status(a.id), late: this.arrearsOf(a).arrears_units > 0 && !a.returnedAt }));
    const n = (f: (x: (typeof st)[number]) => boolean) => st.filter(f).length;
    const paid = (c?: "tNGN") => st.filter((x) => x.a.currency === c).reduce((t, x) => t + BigInt(x.s.total_paid), 0n).toString();
    return { scheme_id: scheme, network: "testnet", riders: st.length, protected: n((x) => x.s.protected), completed: n((x) => x.s.completed), returned: n((x) => !!x.a.returnedAt), behind: n((x) => x.late && !x.s.completed),
      disputes: st.reduce((t, x) => t + (x.a.disputes?.length ?? 0), 0), refused_attempts: st.reduce((t, x) => t + x.a.tenders.length, 0),
      by_asset: Object.fromEntries([...new Set(st.map((x) => x.a.assetType))].map((k) => [k, n((x) => x.a.assetType === k)])), collected: { tngn_units: paid("tNGN"), ckb_shannons: paid(undefined) }, generated_at: now() };
  }

  /** Someone else pays the buyer's invoice. Public: whoever has the invoice already knows its hash and amount. */
  private findInvoice(hash: string) {
    for (const a of this.store.all()) { const inv = a.invoices.find((x) => x.paymentHash === hash); if (inv) return { a, inv }; }
    throw new ApiError("not_found", "invoice not found");
  }
  invoiceView(hash: string) {
    const { a, inv } = this.findInvoice(hash);
    return { payment_hash: hash, invoice: inv.invoiceAddress, state: inv.state, kind: inv.kind, units: inv.units, amount: inv.amount, currency: a.currency ?? "CKB", asset_type: a.assetType, expires_at: inv.expiresAt,
      agent_can_pay: !!this.agent && !!a.demo && a.currency === "tNGN" && inv.kind === "normal", network: "testnet" };
  }
  /** Simulated POS agent: the cash is pretend, the Fiber testnet payment is real and comes from Titlo's own test node. Demo agreements only. */
  agent?: FiberClient;
  agentPay(hash: string) {
    return this.locks.run("agent", async () => {
      const { a, inv } = this.findInvoice(hash);
      if (!this.agent || !a.demo || a.currency !== "tNGN" || inv.kind !== "normal") throw new ApiError("invalid_input", "the simulated agent only pays demo invoices in tNGN (testnet)");
      if (!a.acceptance || a.returnedAt) throw new ApiError("invalid_input", "this agreement is not active");
      if (inv.state !== "Open" && inv.state !== "Paid") throw new ApiError("invalid_input", `this invoice is ${inv.state.toLowerCase()}; ask the buyer for a new one`);
      if (inv.state === "Open") {
        let p = await this.agent.sendPayment({ invoice: inv.invoiceAddress, max_fee_amount: "0x1f4" });
        for (let i = 0; i < 60 && p.status !== "Success" && p.status !== "Failed"; i++) { await new Promise((r) => setTimeout(r, 500)); p = await this.agent.getPayment(inv.paymentHash as Hex); }
        if (p.status !== "Success") throw new ApiError("fiber_error", `the agent's payment did not go through (${p.status})`);
        await this.waitInvoice(a, inv, ["Paid"]);
      }
      const r = a.receipts.find((x) => x.paymentHash === hash)!;
      const tx = a.onchain.agreementTx;
      return { simulated_cash: true, real_fiber_testnet_payment: true, state: inv.state, payment_hash: hash, units: inv.units, amount: inv.amount, currency: "tNGN", paid_at: r.paidAt,
        receipt_url: tx ? `${this.publicBase}/verify?${new URLSearchParams({ a: tx, j: String(r.j), x: r.link })}` : null };
    });
  }

  /** Once a day: commit the audit log of lender money actions to CKB. */
  async anchorAudit(h: { entries: number; head: string }) {
    const prev = this.store.auditAnchor;
    if (!h.entries || prev?.head === h.head || (prev && Date.now() - prev.at < DAY_MS)) return;
    const w = await this.chainWrite("audit", { day: now().slice(0, 10), entries: h.entries, head: h.head });
    this.store.auditAnchor = { at: Date.now(), head: h.head, txHash: w.txHash };
    await this.store.save();
  }
  get auditAnchor() { return this.store.auditAnchor ?? null; }
  /** Saved replies for repeated writes (Idempotency-Key). */
  get replies() { return this.store; }

  coolingEnd(a: AgreementRec) {
    return Date.parse(a.acceptance?.at ?? a.createdAt) + (a.coolingOffDays ?? 0) * DAY_MS;
  }
  inCooling(a: AgreementRec, at = Date.now()) { return !a.returnedAt && at < this.coolingEnd(a); }
  /** Received cooling-off holds in chain order. */
  private coolingHolds(a: AgreementRec) {
    return a.invoices.filter((x) => x.cooling && x.kind === "hold" && x.state === "Received").sort((x, y) => x.preimageIndex - y.preimageIndex);
  }
  /** Chain state to plan the next invoice from: links held in cooling-off count as taken. */
  private planBase(a: AgreementRec) {
    const held = this.coolingHolds(a).reduce((s, x) => s + x.units, 0);
    return { ...a.chain, last: a.chain.last + held };
  }
  /** The asset runs while money is held: a lender-signed day pass per received cooling-off hold (max 7 days each). */
  private async coolingPass(a: AgreementRec, inv: InvoiceRec) {
    const prev = a.invoices.filter((x) => x.dayPass).map((x) => (x.dayPass as { valid_until: number }).valid_until);
    const from = Math.max(Date.now(), ...prev);
    const days = Math.min(7, inv.units);
    return signDayPass(this.ckb, { agreement_id: a.id, pass_id: randomUUID(), days, valid_from: from, valid_until: from + days * DAY_MS, reason: `held payment, up to day ${inv.preimageIndex}` });
  }
  /** Buyer: day passes for held (not yet settled) cooling-off payments. */
  passes(id: string) {
    const a = this.must(id);
    return { passes: a.invoices.filter((x) => x.dayPass).map((x) => ({ day: x.preimageIndex, units: x.units, state: x.state, pass: x.dayPass })),
      grace: (a.graceRequests ?? []).map((g) => ({ ...g })) };
  }

  private close(inv: InvoiceRec, state: InvoiceRec["state"], reason: string) {
    inv.state = state;
    inv.closedAt = now();
    inv.closeReason = reason;
  }

  /** One refresh at a time per invoice: the tracker and a request must not both process the same settlement. */
  private refreshInvoice(a: AgreementRec, inv: InvoiceRec) {
    return this.locks.run(`inv:${inv.paymentHash}`, () => this.refreshInvoiceNow(a, inv));
  }
  private async refreshInvoiceNow(a: AgreementRec, inv: InvoiceRec) {
    const { status } = await this.fiber.getInvoice(inv.paymentHash);
    if (status === inv.state) return;
    if (status === "Paid") {
      // Verified settlement (the lender node reports Paid): credit the ledger, then issue the access credential.
      a.chain = inv.hashIndex < 0
        ? applyCredit(a.chain, inv.units, inv.preimageIndex)
        : applyPaid(a.chain, { units: inv.units, preimageIndex: inv.preimageIndex, hashIndex: inv.hashIndex });
      const link = await linkAt(this.seed(a), a.id, a.n, inv.preimageIndex, this.ver(a));
      const paymentPreimage = inv.holdPreimageEnc ? (this.store.decryptSeed(inv.holdPreimageEnc) as Hex32) : inv.nonce ? await maskLink(link, a.id, inv.nonce) : link;
      a.receipts.push({ j: inv.preimageIndex, link, paymentHash: inv.paymentHash, paymentPreimage, units: inv.units, amount: inv.amount, paidAt: now() });
      this.close(inv, "Paid", "paid");
      await this.store.save();
      await this.issueCredential(a, `settled ${inv.units} unit(s), link ${inv.preimageIndex}`, { creditUnits: inv.units });
      this.emit("payment.received", a, { j: inv.preimageIndex, units: inv.units, amount: inv.amount, payment_hash: inv.paymentHash, kind: inv.kind, units_paid: a.chain.last });
      if (inv.kind === "hold") this.emit("hold.settled", a, { day: inv.preimageIndex, payment_hash: inv.paymentHash, amount: inv.amount });
    } else if (status === "Received") {
      inv.state = "Received";
      inv.receivedAt ??= now();
      if (inv.kind === "hold" && !inv.dayPass) inv.dayPass = await this.coolingPass(a, inv);
    } else {
      this.close(inv, status, status.toLowerCase());
    }
    await this.store.save();
  }

  private async waitInvoice(a: AgreementRec, inv: InvoiceRec, want: InvoiceRec["state"][], timeoutMs = 60_000) {
    const t0 = Date.now();
    while (!want.includes(inv.state)) {
      if (Date.now() - t0 > timeoutMs) throw new ApiError("fiber_error", `invoice did not reach ${want.join("/")}`);
      await new Promise((r) => setTimeout(r, 500));
      await this.refreshInvoice(a, inv);
    }
  }

  /** Weekly progress anchors (docs/product.md), for agreements that moved on since the last one. Demos are too short to need them. */
  private async maybeAnchor(a: AgreementRec) {
    if (a.demo || a.returnedAt || !a.onchain.agreementTx || a.chain.last < 1) return;
    const last = a.onchain.anchors.at(-1);
    const since = Date.parse(last?.at ?? a.acceptance?.at ?? a.createdAt);
    if ((last?.j ?? 0) < a.chain.last && Date.now() - since > 7 * DAY_MS) await this.anchor(a.id);
  }

  /** Tracker tick: apply payments and enforce hold deadlines (Correction 6). */
  async tick() {
    for (const a of this.store.all()) {
      try { await this.maybeProtect(a); } catch (e) { console.error(`protect ${a.id.slice(0, 10)}: ${(e as Error).message}`); }
      try { await this.maybeMintTitle(a); await this.maybeReleaseTitle(a); } catch (e) { console.error(`title ${a.id.slice(0, 10)}: ${(e as Error).message}`); }
      try { await this.maybeAnchor(a); } catch (e) { console.error(`anchor ${a.id.slice(0, 10)}: ${(e as Error).message}`); }
      // Cooling-off window over and no return: the product is fine, so the held days are settled (docs/product.md).
      try {
        const held = this.coolingHolds(a);
        if (!a.returnedAt && held.length && Date.now() >= this.coolingEnd(a)) await this.settleHold(a.id, held[held.length - 1]!.preimageIndex);
      } catch (e) { console.error(`cooling settle ${a.id.slice(0, 10)}: ${(e as Error).message}`); }
      try { await this.refreshRefunds(a); await this.syncLog(a); await this.syncCodes(a); } catch (e) { console.error(`receipt log ${a.id.slice(0, 10)}: ${(e as Error).message}`); }
      for (const inv of a.invoices.filter((x) => x.state === "Open" || x.state === "Received")) {
        try {
          await this.refreshInvoice(a, inv);
          if (inv.kind === "hold" && inv.state === "Received" && inv.holdDeadline && Date.parse(inv.holdDeadline) < Date.now())
            await this.cancelReceivedHold(a, inv, "hold_expired");
        } catch (e) {
          console.error(`tick ${a.id.slice(0, 10)} ${inv.paymentHash.slice(0, 10)}: ${(e as Error).message}`);
        }
      }
    }
  }
}

export { toHex32 };

/** Anchor commitment: SHA256(x_j || salt), 64-byte preimage. */
async function commit(link: Hex32, salt: Hex32): Promise<Hex32> {
  const buf = new Uint8Array(64);
  buf.set(Buffer.from(link.slice(2), "hex"), 0);
  buf.set(Buffer.from(salt.slice(2), "hex"), 32);
  return bytesToHex(await sha256Bytes(buf));
}
