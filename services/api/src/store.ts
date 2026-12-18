import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ChainState, Hex32 } from "@titlo/core";

export type AssetType = "bike" | "car" | "solar" | "phone";
export type InvoiceKind = "normal" | "hold";
export type InvoiceState = "Open" | "Received" | "Paid" | "Cancelled" | "Expired";

export interface InvoiceRec {
  paymentHash: Hex32;
  invoiceAddress: string;
  kind: InvoiceKind;
  units: number;
  hashIndex: number;
  preimageIndex: number;
  amount: string; // shannons, decimal string
  state: InvoiceState;
  createdAt: string;
  expiresAt: string;
  holdDeadline?: string;
  /** Cooling-off hold: settled together at the window end, or cancelled together on a return. */
  cooling?: boolean;
  /** Lender-signed day pass issued when a cooling-off hold is received (the asset runs while money is held). */
  dayPass?: unknown;
  /** When the lender's node first reported a hold as received. */
  receivedAt?: string;
  closedAt?: string;
  closeReason?: string;
  /** v2 hold: independent random preimage (encrypted like the seed); its hash is not a chain link. */
  holdPreimageEnc?: string;
  /** Masked chain invoice (C14): public nonce; preimage = x_j XOR pad(agreement id, nonce). */
  nonce?: Hex32;
}

/** Payment receipt: proof that a payment settled. `paymentPreimage` is the Fiber preimage (x_j for normal invoices, an
 * independent random value for holds); `link` is the chain link x_j credited for it (private, buyer/lender only). */
export interface ReceiptRec { j: number; link: Hex32; paymentHash: Hex32; paymentPreimage?: Hex32; units: number; amount: string; paidAt: string }
export interface RefundRec { kind: "hold_cancel" | "keysend" | "rebate"; paymentHash: Hex32; amount: string; reason: string; status: string; at: string; customRecords?: Record<string, string>;
  /** Units of settled payments refunded (debited from the ownership ledger). Absent for rebates and hold releases. */
  units?: number }
export interface ReturnRec { id: string; reason: string; requestedAt: string; holdsCancelled: Hex32[]; refundPaymentHash?: Hex32; refundAmount: string; status: string; txHash?: string }
export interface TenderRec { id: string; amount: string; method: string; note?: string; at: string; recordHash: Hex32; txHash?: string }
export interface GraceRequest { id: string; days: number; reason: string; at: string; status: "pending" | "approved" | "declined"; decidedAt?: string; pass?: unknown }
/** Buyer-made share link: only the token's hash is stored. */
export interface ShareRec { id: string; tokenHash: string; scope: "summary" | "full"; expiresAt: string; at: string; revokedAt?: string }
export interface DisputeRec { id: string; reason: string; at: string; recordHash: Hex32; txHash?: string }
export interface AnchorRec { j: number; salt: Hex32; commitment: Hex32; txHash: string; at: string }
export interface TitleRec {
  sporeId: string; mintTx: string; depositOutPoint: { txHash: string; index: number }; depositShannons: string;
  lockArgs: string; releaseTx?: string; releasedAt?: string;
  /** 3 = titlo-lock v3 (C29); absent = the lock matching the agreement's chain version. */
  lockVersion?: 3;
  /** Agreed return (titlo-lock path b): deposit to buyer, title back to lender. */
  returnRelease?: { buyerCell?: { txHash: string; index: number }; fundTx?: string; fingerprint?: string; txHash?: string; at?: string };
  /** Token deposit held in the deposit cell (tNGN base units), for tNGN agreements. */
  depositUdt?: string;
}
export interface OnchainRec { agreementTx?: string; protectedTx?: string; /** Buyer and lender only. */ protectedSalt?: Hex32; anchors: AnchorRec[]; errors: string[]; title?: TitleRec; titleAttempts?: number; releaseAttempts?: number }

export interface AgreementRec {
  id: Hex32;
  createdAt: string;
  assetType: AssetType;
  assetDescription: string;
  n: number;
  unitPrice: string;
  cashPrice: string;
  hpPrice: string;
  deposit: string;
  threshold: { num: number; den: number };
  buyerPubkey: string; // buyer's Fiber node pubkey ("" until the buyer's node registers)
  buyerLockHash: Hex32; // 0x00.. until the buyer accepts
  buyerTokenHash?: Hex32; // SHA-256 of the per-agreement buyer bearer token (token itself is only in the share link)
  /** Buyer keys given out by signing in with the passkey that accepted the agreement. */
  signInKeys?: { hash: Hex32; until: number }[];
  buyerAddress?: string;
  acceptance?: { address: string; message: string; signature: string; identity: string; signType: string; at: string };
  /** Lender-signed completion authorisation, once every instalment is credited. */
  completion?: import("@titlo/ckb").SignedCompletion;
  nodeFunding?: { address: string; amount: string; txHash: string; at: string; tngnUnits?: string };
  lenderPubkey: string;
  lenderCkbPubkey: string;
  x0: Hex32;
  seedEnc: string; // base64(iv|tag|ciphertext), AES-256-GCM — never returned by the API
  chain: ChainState;
  invoices: InvoiceRec[];
  receipts: ReceiptRec[];
  refunds: RefundRec[];
  returns: ReturnRec[];
  tenders: TenderRec[];
  grace?: { passId: string; days: number; reason: string; at: string }[];
  graceRequests?: GraceRequest[];
  shares?: ShareRec[];
  disputes?: DisputeRec[];
  /** Union or government scheme this agreement belongs to (only totals are shown to it). */
  schemeId?: string;
  /** Demo only: hash of the visitor's lender-side key, valid for this one agreement. */
  lenderTokenHash?: Hex32;
  onchain: OnchainRec;
  /** Absent = CKB (shannons). "tNGN" = tNGN (testnet xUDT) base units, 2 decimals. */
  currency?: "tNGN";
  /** Cooling-off window in days from acceptance (default 7, max 7: below Fiber's 14-day hold limit). */
  coolingOffDays?: number;
  /** 1 = legacy plain SHA-256 chain (pre security review); 2 = domain-separated chain (TITLO/chain/v2). */
  chainVersion?: 1 | 2;
  /** Latest lender-signed device-access credential, issued from the reconciled ledger. */
  access?: { seq: number; until: number; credential: import("@titlo/ckb").SignedAccessCredential };
  /** Set when the buyer returns the product: no further invoices. */
  returnedAt?: string;
  /** Created by the public "Try the demo" button (src/demo.ts limits apply). */
  demo?: true;
  /** Solar agreements: OpenPAYGO codes and the simulated device's state. */
  paygo?: import("./paygo.js").PaygoState;
  /** Append-only, lender-signed, hash-linked receipt log (packages/ckb/src/receiptlog.ts). */
  log?: import("@titlo/ckb").SignedReceiptEvent[];
}

export interface IdemRec { at: number; bodyHash: string; status: number; enc: string }
interface Data { version: 1; agreements: Record<string, AgreementRec>; idem?: Record<string, IdemRec>; auditAnchor?: { at: number; head: string; txHash: string };
  /** Payments that are not instalments (src/side.ts). */
  side?: import("./side.js").SideData }

export class Store {
  private data: Data = { version: 1, agreements: {} };
  private writing: Promise<void> = Promise.resolve();
  constructor(private readonly file: string, private readonly key: Buffer) {}

  async load() {
    try { this.data = JSON.parse(await readFile(this.file, "utf8")) as Data; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    // Migrate records created before Phase 4 (no on-chain fields).
    for (const a of Object.values(this.data.agreements)) {
      a.onchain ??= { anchors: [], errors: [] };
      a.buyerLockHash ??= ("0x" + "00".repeat(32)) as Hex32;
      a.lenderCkbPubkey ??= "";
    }
  }

  /** Serialised atomic write (tmp + rename), mode 600. */
  save(): Promise<void> {
    this.writing = this.writing.then(async () => {
      await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
      await rename(tmp, this.file);
    });
    return this.writing;
  }

  get(id: string): AgreementRec | undefined { return this.data.agreements[id.toLowerCase()]; }
  all(): AgreementRec[] { return Object.values(this.data.agreements); }
  put(a: AgreementRec) { this.data.agreements[a.id] = a; }

  /** Saved replies for repeated writes, kept 24 hours and encrypted: a reply can hold a buyer key. */
  idemGet(k: string) { const r = this.data.idem?.[k]; return r && Date.now() - r.at < 86_400_000 ? r : undefined; }
  idemPut(k: string, r: IdemRec) {
    const m = (this.data.idem ??= {});
    for (const [x, v] of Object.entries(m)) if (Date.now() - v.at > 86_400_000) delete m[x];
    m[k] = r;
    return this.save();
  }
  get side() { return (this.data.side ??= { pays: {}, meters: {}, care: {} }); }
  get auditAnchor() { return this.data.auditAnchor; }
  set auditAnchor(v) { this.data.auditAnchor = v; }
  encryptText(s: string) { return this.encryptSeed(("0x" + Buffer.from(s, "utf8").toString("hex")) as Hex32); }
  decryptText(s: string) { return Buffer.from(this.decryptSeed(s).slice(2), "hex").toString("utf8"); }

  encryptSeed(seed: Hex32): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    const ct = Buffer.concat([c.update(Buffer.from(seed.slice(2), "hex")), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
  }
  decryptSeed(enc: string): Hex32 {
    const b = Buffer.from(enc, "base64");
    const d = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return ("0x" + Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("hex")) as Hex32;
  }
}
