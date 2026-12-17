/**
 * Phase 6 gate (live, CKB testnet): verify a real Fiber receipt against the on-chain agreement,
 * and reject tampered receipts. Uses only chain data (no Titlo server).
 * Receipt: Phase 4 gate, agreement 0x9c9aa693…, x_2 = buyer-test node's payment_preimage.
 */
import { testnetClient, verifyReceipt, VerifyError } from "../src/index";

const AG_TX = "0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3";
const X2 = "0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f";
const ANCHOR_TX = "0x4fa9a7e2531da3facaf716182ba4b70a0ec9923df10ed5646623d960c66e968c";
const PROT_TX = "0xe5bbe187902e3d9ecc3b275ee52d3b8eaa00c7ee26183841e31e466490f4a181";
const TENDER_TX = "0x347714951fdfd92472d4115da1c86215c91b15c425dfdbdd86df94946c64b737";
const SALT = process.env.ANCHOR_SALT ?? ""; // from the API's receipt record (not secret; not committed)

const client = testnetClient();
let fail = 0;
const check = (label: string, ok: boolean, extra = "") => { if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"} ${label}${extra ? " " + extra : ""}`); };

const real = await verifyReceipt(client, { agreementTx: AG_TX, link: X2, j: 2, ...(SALT ? { anchors: [{ tx: ANCHOR_TX, salt: SALT }] } : {}), protectedTx: PROT_TX });
check("real receipt x_2 valid against on-chain x0", real.receipt_valid && real.lender_sig_valid && real.units_proven === 2,
  `block=${real.agreement_block} total_paid_proven=${real.total_paid_proven}/${real.hp_price} threshold=${real.threshold} protected=${real.protected_by_receipt}`);
if (SALT) check("anchor commitment matches", real.anchors[0]?.commitment_matches === true);
check("protected record verifies", real.protected_record?.link_valid === true);

const wrongJ = await verifyReceipt(client, { agreementTx: AG_TX, link: X2, j: 3 });
check("tampered: wrong index j=3 rejected", !wrongJ.receipt_valid && wrongJ.units_proven === 0, `reason="${wrongJ.reason}"`);
const flipped = X2.slice(0, -1) + (X2.endsWith("f") ? "e" : "f");
const bitflip = await verifyReceipt(client, { agreementTx: AG_TX, link: flipped, j: 2 });
check("tampered: one hex digit changed rejected", !bitflip.receipt_valid, `reason="${bitflip.reason}"`);
const beyond = await verifyReceipt(client, { agreementTx: AG_TX, link: X2, j: 99 });
check("tampered: j beyond N rejected", !beyond.receipt_valid, `reason="${beyond.reason}"`);
if (SALT) {
  const badSalt = await verifyReceipt(client, { agreementTx: AG_TX, link: X2, j: 2, anchors: [{ tx: ANCHOR_TX, salt: "0x" + "00".repeat(32) }] });
  check("tampered: wrong anchor salt -> no match", badSalt.receipt_valid && !badSalt.anchors[0]!.commitment_matches);
}
let code = "";
try { await verifyReceipt(client, { agreementTx: TENDER_TX, link: X2, j: 2 }); } catch (e) { code = (e as VerifyError).code; }
check("tampered: non-agreement tx as agreement -> not_found", code === "not_found");

console.log(fail === 0 ? "VERIFY GATE: PASS" : `VERIFY GATE: FAIL (${fail})`);
process.exit(fail ? 1 : 0);
