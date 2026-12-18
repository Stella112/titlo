# Titlo

**Titlo turns every instalment payment into proof of ownership.**

**Testnet only.** Titlo runs on CKB testnet and Fiber testnet (`Fibt`). Testnet CKB and tNGN (testnet) have no value and cannot be redeemed.

- **Live demo:** https://titlo.xyz
- **API and AI assistant guide:** https://titlo.xyz/docs

## The problem

People who buy motorbikes, solar kits and phones in instalments often hold no proof they can use. Records sit with the lender. A missed or disputed payment can cost the buyer the bike, even after most of the price is paid.

## What Titlo does

1. The buyer opens a link, reads the agreement in plain words and accepts it with a JoyID passkey. The agreement goes on CKB.
2. The buyer pays day by day over Fiber. Each payment gives a receipt that anyone can check against CKB.
3. The bike or solar kit (simulated) unlocks when the lender's node has settled the payment.
4. During cooling-off, or for a conditional day, the payment is only held. Cancelling it releases the money to the buyer.
5. Once the buyer has paid 1/2 of the price (3/5 for vehicles), a **Protected** record goes on CKB. Scanning the bike's code shows it.
6. The last payment releases the digital title record and the deposit to the buyer, enforced by a CKB lock script.

A Spore title is a digital record and evidence. It is **not** a registered vehicle title.

## How it uses Fiber and CKB

```
 Buyer's phone                     Titlo server                       CKB testnet
 ┌───────────────────────┐        ┌────────────────────────────┐     ┌──────────────────────────┐
 │ Web app, JoyID passkey│  WSS   │ Hub node ── Lender node    │     │ Agreement (holds x0)     │
 │ Fiber node (fiber-js) ├────────┤ REST API, MCP server       ├─────┤ Protected, dispute and   │
 │ Receipt check         │ HTTPS  │ Signed receipt log         │     │ refused-payment records  │
 └──────────┬────────────┘        └────────────────────────────┘     │ titlo-lock: title +      │
            │                                                        │ deposit                  │
            └────────────── receipts are checked directly ───────────┤                          │
                                                                     └──────────────────────────┘
```

- **Receipts:** each agreement has a hash chain. Its root, x0, is in the agreement on CKB. Paying for k days reveals the value k steps further along. Hashing that value back must give x0.
- **Masked invoices:** the invoice carries the chain value hidden by a fresh number, so an unpaid invoice reveals nothing.
- **Holds:** conditional payments use hold invoices with their own random hash. They never touch the chain.
- **Receipt log:** the lender signs every event and links it to the one before, so a removed or changed entry shows.
- **titlo-lock (Rust):** releases the title and deposit only to the buyer, with the final receipt and the lender's signature. If the lender is silent, the buyer can release them after a waiting time, in which the lender can object only with a signed public record. The lender has no way to take them back alone.
- **Check before paying:** the buyer's phone compares every invoice with the lender-signed agreement on CKB and refuses a swapped one.
- **tNGN (testnet):** our own test token (xUDT), paid over Fiber token channels.

## Implemented, tested, simulated, roadmap

A summary. [docs/status.md](docs/status.md) has every function, its evidence and its limits.

| | What |
|---|---|
| **Tested on testnet** | Multi-hop Fiber payments in CKB and tNGN. Receipts checked against CKB. Holds settled and cancelled. Cooling-off return. Protected, dispute and refused-payment records. Title and deposit release, with and without the lender. Swapped invoices refused before payment. Someone else paying. Grace decisions. Expiring share links. Rights pack. AI explanations. AI contract check. Paid AI audit over Fiber (HTTP 402). Usage batches and care steps. Register of approved lenders on CKB. Access tokens on every Fiber node. Solar codes. |
| **Tested in a desktop browser** | Usage, care step and lender register screens. Payment from the Fiber node inside the page, in CKB and tNGN. Channel funded from the buyer's own wallet (a test key stood in for JoyID). Backup and restore with a passphrase. Taking money out of a channel and reopening. Lender, union, investor and asset pages. |
| **Implemented, not fully tested** | A separate watchtower for phone nodes (connection tested; punishing an old channel state not tested). JoyID and payment on more than one phone (one run done: agreement accepted, one day paid). Getting money back from an old channel after losing the phone (closing is tested, the final claim is not). Passkey-protected key and restore on a second phone. Read aloud in each language. |
| **Simulated** | Bike controller, solar device, usage meter, payment agent and cash. |
| **Roadmap** | An independently run watchtower, live event subscription, real naira, physical devices, other sectors, mainnet. |

**Measured on testnet, 18 December 2026** (all three Fiber nodes on one server, so a phone will be slower)

| What | Median | Runs |
|---|---|---|
| Payment through the hub, sent to receipt in hand | 0.22 s | 10 |
| Cancelling a held payment, to the money confirmed back with the payer | 0.22 s | 5 |
| Checking a receipt against CKB | 0.16 s | 5 |

**Limits to know**
- A phone that stays offline is not guaranteed protection. Our watchtower can act for it, but it shares the hub's server and its punishment step was not tested.
- Refunds after settlement are voluntary payments by the lender. Nothing guarantees them.
- The Hire-Purchase Act text was compared with the published Act, not by a lawyer. It covers motor vehicles; a solar kit is probably outside it (section 1), so the app makes no legal claim for those. Documents are drafts, not legal advice.
- The Pidgin, Yoruba and Hausa texts have not been checked by a native speaker.
- The demo pays for its buyers' channel funding from a test wallet.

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
