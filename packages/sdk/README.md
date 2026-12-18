# @titlo/sdk (testnet)

Pay for a contract audit over Fiber, one payment per result. Part of this repository; not published to npm.

```ts
import { FiberClient } from "@titlo/fiber";
import { Titlo, fiberWallet } from "@titlo/sdk";

const titlo = new Titlo({
  wallet: fiberWallet(new FiberClient("http://127.0.0.1:8227")),
  payees: ["02281b49a2d4b8e542ceaa95036a779d19e4871caa5b922d2b3d1f13b149ccad2e"],
  maxPerAudit: 100_000_000n, // 1 testnet CKB
  maxPerDay: 500_000_000n,
});
const report = await titlo.audit(contractText);
```

- The invoice is read by your own node and checked before paying: payee, amount, token, network, time left, document.
- The route fee is quoted with `dry_run` and capped. Your limits are kept in this process; a restart resets the day's count.
- If no report comes, `audit` throws `audit_failed`. `details.money_back` is true only when your own node reports the payment as failed.
- Repeating a request after a dropped connection never pays twice.
