![Titlo: every instalment is proof you own it](docs/img/hero.jpg)

# Titlo

**Titlo turns every instalment payment into proof of ownership.** The secret that completes a Fiber payment becomes the buyer's receipt, and anyone the buyer shows it to can check it against CKB.

**[Try the demo](https://titlo.xyz)** · **[Check a real receipt, no sign-in](https://titlo.xyz/verify?a=0x2c469839cdbc95bfb3812e0356b74156feea7fa30051dc6ab1672565e2a8eb55&j=1&x=0x94cf0c34b9c72d1fe1595011febdfd8fdf4774674679281849820be350b0fb1e)** · **[API and AI assistant guide](https://titlo.xyz/docs)** · **[What is tested](docs/status.md)**

> **Testnet only.** CKB testnet and Fiber testnet. Test money has no value. The bike, solar kit, meter and agent's cash are simulated.

| | |
|---|---|
| **Problem** | Nigerians buy motorbikes, solar kits and more in instalments, but the payment records stay with the seller. In a dispute the buyer may have nothing to show. |
| **Solution** | Each payment gives the buyer a receipt that the seller cannot quietly change. After the last one, the digital title and deposit are released to the buyer on CKB. |
| **For** | Buyers who pay bit by bit, the lenders who finance them, and the investors and unions who need records they can check. |

## One journey, four steps

![Sign, pay a day, unlock, check the receipt](docs/img/journey.jpg)

1. **Sign.** The buyer accepts with a JoyID passkey. The agreement goes on CKB.
2. **Pay a day.** A Fiber node inside the web page pays the lender.
3. **Unlock.** The receipt arrives and the bike (simulated) unlocks.
4. **Check.** The receipt is checked in the browser against CKB.

## Proof that is easy to check

![A valid receipt, and the same receipt refused after one change](docs/img/proof.jpg)

## Where Fiber and CKB are used

| Fiber Network | CKB |
|---|---|
| Daily payments through a hub, from a node in the browser | The signed agreement, with the root every receipt must match |
| Receipts, made from the payment's own secret | Protected, dispute and refused-payment records |
| Held payments that the lender can give back | The digital title (a Spore) and the deposit |
| Paid contract audits: no report, no charge | Our Rust lock script, which releases both only to the buyer |

```mermaid
flowchart LR
  B["Buyer's phone<br/>web app, JoyID, Fiber node"] -- Fiber payment --> H[Hub node] -- Fiber payment --> L[Lender node]
  L -. payment secret = receipt .-> B
  L --- A["REST API, MCP server,<br/>signed receipt log"]
  A -- agreement, records --> C[("CKB testnet")]
  C -- title and deposit --> B
  B -- checks receipts directly --> C
```

## More screens

| Lender: collect a held payment or give it back | Contract check: AI reads, code does the sums |
|---|---|
| ![Lender requests](docs/img/lender.jpg) | ![Contract check finds charges above the stated total](docs/img/contract-check.jpg) |

| Last payment made: title and deposit released | Protected: what anyone sees when they scan the bike |
|---|---|
| ![Title release transactions](docs/img/title-release.jpg) | <img src="docs/img/protected.jpg" width="320" alt="Protected status, with its record found on CKB"> |

## Real transactions

| What happened | CKB testnet |
|---|---|
| Agreement signed, in the run shown above | [`0x2c469839…eb55`](https://testnet.explorer.nervos.org/transaction/0x2c469839cdbc95bfb3812e0356b74156feea7fa30051dc6ab1672565e2a8eb55) |
| Buyer reached Protected, same run | [`0xbee9d4b9…610b`](https://testnet.explorer.nervos.org/transaction/0xbee9d4b97507cc1b2095c02592764640efe07367c1fcd96749fa371faf1f610b) |
| Title and deposit released to the buyer, same run | [`0x38aa31e8…7a9b`](https://testnet.explorer.nervos.org/transaction/0x38aa31e8be81d3f2cb2637be38c8b53bcf165fda2dc4a566f5442ed29c507a9b) |
| Agreement accepted with a real JoyID passkey | [`0x65737032…a852`](https://testnet.explorer.nervos.org/transaction/0x65737032b741a00b4c042dc3a174e853bcf4829342ab2903a2948adff237a852) |
| Title claimed by the buyer alone, lender silent | [`0x4af22b04…38a6`](https://testnet.explorer.nervos.org/transaction/0x4af22b042558173f454032237fd214b558b929f6dbc1921e67a49c66163f38a6) |

The run shown above used a test key in place of the JoyID fingerprint.

## Try it yourself

1. Open [titlo.xyz](https://titlo.xyz) and choose **Try it: buy a demo bike**.
2. Choose **Continue with JoyID**, then **Sign the agreement**.
3. Choose **Get ready to pay**. Opening a real Fiber channel takes 2 to 5 minutes. Keep the page open.
4. Choose **Today**. The receipt arrives and the bike unlocks.
5. Choose **Check my receipt**.

Then look under **More options**: try a swapped invoice and see it refused, or hold a payment and give it back as the lender. There are 20 new demos a day in total and 5 per network, reset at 00:00 UTC. [Receipt checks](https://titlo.xyz/verify) and the [contract check](https://titlo.xyz/check) need no demo.

## What makes it safe

- **An unpaid invoice proves nothing.** The receipt value is hidden until the payment completes.
- **A swapped invoice is refused before paying.** The phone compares it with the signed agreement on CKB.
- **Held payments never count as ownership** until the lender collects them.
- **The receipt log is signed and linked,** so a removed or changed entry shows.
- **The lender cannot take the title back alone.** If the lender goes silent, the buyer can claim the title and deposit after a waiting time.

## Implemented, tested, simulated, roadmap

A summary. [docs/status.md](docs/status.md) has every function, its evidence and its limits.

| | What |
|---|---|
| **Tested on testnet** | Multi-hop Fiber payments in CKB and tNGN. Receipts checked against CKB. Holds settled and cancelled. Cooling-off return. Protected, dispute and refused-payment records. Title and deposit release, with and without the lender. Swapped invoices refused before payment. Someone else paying. Grace decisions. Expiring share links. Rights pack. AI explanations. AI contract check. Paid AI audit over Fiber (HTTP 402). Usage batches and care steps. Register of approved lenders on CKB. Access tokens on every Fiber node. Solar codes. |
| **Tested in a desktop browser** | Usage, care step and lender register screens. Payment from the Fiber node inside the page, in CKB and tNGN. Channel funded from the buyer's own wallet (a test key stood in for JoyID). Backup and restore with a passphrase. Taking money out of a channel and reopening. Lender, union, investor and asset pages. |
| **Implemented, not fully tested** | A separate watchtower for phone nodes (connection tested; punishing an old channel state not tested). JoyID and payment on more than one phone (one run done: agreement accepted, one day paid). Getting money back from an old channel after losing the phone (closing is tested, the final claim is not). Passkey-protected key and restore on a second phone. Read aloud in each language. |
| **Simulated** | Bike controller, solar device, usage meter, payment agent and cash. |
| **Roadmap** | An independently run watchtower, live event subscription, real naira, physical devices, other sectors, mainnet. |

**Measured on testnet, 18 December 2026** (all Fiber nodes on one server; a phone is slower)

| What | Median | Runs |
|---|---|---|
| Payment through the hub, sent to receipt in hand | 0.22 s | 10 |
| Cancelling a held payment, to the money confirmed back with the payer | 0.22 s | 5 |
| Checking a receipt against CKB | 0.16 s | 5 |

From a browser, most payments took 4 to 6 seconds. One took 43 seconds, and the cause is not known.

<details>
<summary><b>Limits to know</b></summary>

- The title is a digital record and evidence. It is **not** a registered vehicle title.
- The lender creates the receipt chain, so a receipt is used together with the signed log and the agreement on CKB.
- A phone that stays offline is not guaranteed protection. Our watchtower can act for it, but it shares the hub's server and its punishment step was not tested.
- Refunds after settlement are voluntary payments by the lender. Nothing guarantees them.
- The Hire-Purchase Act text was compared with the published Act, not by a lawyer. It covers motor vehicles; a solar kit is probably outside it (section 1), so the app makes no legal claim for those. Documents are drafts, not legal advice.
- The Pidgin, Yoruba and Hausa texts have not been checked by a native speaker.
- The demo pays for its buyers' channel funding from a test wallet.

</details>

## Run it locally

You need Node 20 or later and pnpm. This uses a stand-in Fiber node and no real chain writes.

```bash
pnpm install
cd services/api && npx tsx scripts/dev-stub.ts     # API on 127.0.0.1:8840; prints test links
cd apps/web && pnpm dev                            # web app on http://localhost:3200
```

Offline tests:

```bash
npx vitest run --root packages/core
npx vitest run --root packages/ckb
cd services/api && npx tsx scripts/features-test.ts   # also: invoice-log-test, demo-limits-test, demo-route-test, paygo-test
```

Running the full system needs three Fiber v0.10.1 nodes. Configuration is in `infra/`; variable names are in `.env.example`.

## Repository

| Folder | Contents |
|---|---|
| `apps/web` | Web app: buyer, lender, verifier, investor, union, agent, simulators |
| `services/api` | REST API, lender logic, AI, webhooks, live tests (`scripts/e2e-*.ts`) |
| `services/mcp` | MCP server with 16 tools |
| `packages/core`, `packages/ckb`, `packages/fiber` | Hash chain, CKB records, typed Fiber client |
| `contracts/titlo-lock-v3` | CKB lock script for the title and deposit |
| `docs` | [Full description](docs/full-description.md), [Status](docs/status.md), [evidence log](docs/build-log.md), [API](docs/api.md), [MCP](docs/mcp.md), [quick start](docs/quickstart.md), [demo script](docs/demo-script.md) |
