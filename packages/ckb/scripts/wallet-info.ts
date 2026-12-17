// Prints the lender wallet's testnet address, pubkey and balance. Never prints the private key.
import { ccc } from "@ckb-ccc/core";
const client = new ccc.ClientPublicTestnet();
const signer = new ccc.SignerCkbPrivateKey(client, process.env.CKB_LENDER_PRIVKEY!);
const addr = await signer.getRecommendedAddressObj();
console.log("address:", addr.toString());
console.log("pubkey:", signer.publicKey);
console.log("lock_hash:", addr.script.hash());
console.log("balance_ckb:", ccc.fixedPointToString(await signer.getBalance()));
process.exit(0);
