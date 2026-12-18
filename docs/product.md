# Titlo — Full Product Description

> **Corrections (security review, 2026-12-18).** This document is the product vision as written. Where it conflicts with `docs/status.md`, status.md is right:
> - `final_expiry_delta` minimum is 160 minutes, not 16 hours.
> - Refunds are automatic only for unsettled holds; refunds after settlement are lender-initiated and not guaranteed.
> - The Spore is evidence, not a registered title.
> - Hire-Purchase Act thresholds, s.6 statements, tender records and s.84 certification are unverified against the statute and are not legal advice.
> - Payment hashes are not chain links (v2 domain-separated chain).
> - Devices unlock from lender-signed credentials issued from a reconciled ledger, not from raw receipts.

*As of 17 Dec 2026 · Maris* — source of truth for product details (CLAUDE.md §3). Pasted into the build session on 2026-12-17; differences from the build are logged in `docs/build-log.md` → "Product doc vs build".

---

## Identity

Titlo turns every instalment payment into proof of ownership. People buying a bike, car, solar kit or phone pay over Fiber Network. Each payment unlocks the asset instantly and gives the buyer a receipt the lender cannot forge, delete or deny.

Downtime the lender caused is refunded automatically, and so is a faulty product. At the final payment, the title and deposit move to the buyer on-chain, and the lender cannot stop it.

| Item | Detail |
| --- | --- |
| Name | Titlo, from "title" (Latin titulus, an inscription or title): the ownership title the buyer earns |
| Tagline | Pay. Prove. Own. |
| Event | Show Me the Use Case: Fiber Network Product Hackathon (Nervos CKB, CKBoost), $20,000 pool |
| Deadline | Fri 18 Dec 2026, 23:59 UTC (Sat 19 Dec, 00:59 Lagos) |
| Builder | Solo, with AI tooling |
| Deployment | CKB and Fiber testnet, clearly labelled. Mainnet is on the roadmap |

---

## The problem

Millions of Africans buy their livelihood in instalments, and the lender holds every record. Riders, drivers and PAYGo households have no independent proof of what they paid, so they lose assets, deposits and money they cannot claw back.

### Who buys in instalments

- Okada and keke riders and ride-hailing drivers buy vehicles through hire purchase, paying daily or weekly.
- Households buy solar kits, phones, TVs, fridges and work tools on pay-as-you-go (PAYGo).
- The lender controls the app, the ledger and the remote kill-switch.

### The harm

| Harm | Evidence |
| --- | --- |
| Seizure near completion | Kenya's Parliament summoned Watu, Mogo and Tugende over repossessions near completion; the same happens in Uganda. Deposits are forfeited |
| Overpaying | Okada riders repay up to 3x the bike's value |
| Billing disputes | Moove's help centre has articles titled "Driver is charged the remittance even after returning the vehicle" and "Effective Days Calculation" |
| Ownership withheld | Kenyan riders finish paying and never receive their logbooks |
| Lender exit | Moove charged about ₦9,400/day for 48 months plus a ₦100k fee after completion, and seized cars with deposits forfeited. On leaving Nigeria (8 Oct 2026) it moved ₦35bn of cars only to drivers it judged "eligible", using records only Moove held |
| Locked despite paying | M-KOPA devices lock even after recent payments |
| State response | Lagos launched the ELRA/NATOMORAS leasing scheme (Apr 2026) to end exploitative hire purchase. It tracks bikes but has nothing that proves payments |

### The law protects buyers who cannot prove anything

Nigeria's Hire-Purchase Act (Cap H4):

- **s.3:** the lender must disclose the cash price against the hire-purchase price.
- **s.6:** the buyer can demand a signed statement of payments. If the lender refuses within 14 days it cannot enforce the agreement; after a month the refusal becomes an offence.
- **s.9:** once half is paid or tendered (three-fifths for motor vehicles), repossession needs a court. A seizure without one ends the agreement and lets the buyer recover everything paid (Adesanya v Balogun).

### Lenders lose too

- Collections are expensive and disputes are constant.
- Only 51% of PAYGo customers fully repay within 1.5x the planned term.
- Debt is hard to raise without verifiable data. Goldfinch's $5M loan to Tugende defaulted after an unauthorised $1.9M diversion.

### Credit history is held captive

M-KOPA treats every repayment as a data point in its own credit profile. When microfinance banks asked PAYGo firms for data on customers who finished paying, the firms refused. A rider who paid perfectly for four years leaves with no record.

No existing system gives the buyer a receipt that proves itself.

---

## Users and stakeholders

Lenders, investors and schemes pay for Titlo; buyers use it free.

| Group | Type | What Titlo gives them |
| --- | --- | --- |
| Okada and keke riders | Primary user | Instant unlock, proof, legal protection, title |
| Ride-hailing drivers | Primary user | The same, plus downtime refunds |
| Solar and PAYGo households (Sun King ~10M customers; M-KOPA 4.8M in Kenya) | Primary user | Proof, fair locking, refunds, faulty-product returns, ownership |
| Buyers of phones, appliances and tools (sewing machines, generators, pumps) | Primary user | The same engine |
| Asset lenders (MAX: $56M deployed, 60k drivers, 21k owners, profitable; Gozem 7k+ vehicles; LagRide 3,500 cars; small okada lenders) | Paying customer | Cheap instant collection, no disputes, automatic lock and unlock, a portfolio investors trust |
| Debt investors and securitisers (Sun King's $156M deal) | Paying customer | Verifiable repayment data |
| Other lenders | Paying customer | A buyer's proven history, shared by the buyer |
| ELRA, NATOMORAS, unions | Partner | A payment-proof layer and a scheme dashboard |
| Police, courts, union officials | Verifier | Scan a QR to see paid status and "Protected" |
| CBN sandbox | Regulator | Transparent, non-custodial rails |

### Example people

- **Musa**, an okada rider in Lagos, pays ₦3,500 a day and fears being seized at month 20.
- **Chika**, a ride-hailing driver, was charged for days her car sat in the lender's workshop.
- **Mama Ngozi** has a solar kit that locked even though she had paid.

---

## Solution and user journeys

Titlo makes eight promises, each delivered by Fiber payments and CKB cells rather than by the lender's goodwill.

### The eight promises

1. **Every payment is proof:** a cryptographic receipt on the buyer's phone.
2. **Instant unlock,** even offline.
3. **Automatic refunds** for lender-caused downtime and faulty products. If the lender does nothing, the buyer is refunded.
4. **Legal protection anyone can check:** "Protected" once the legal threshold is passed.
5. **Ownership that transfers itself:** title and deposit release on-chain.
6. **Refused payments still count:** a refusal is recorded as legal tender.
7. **Portable history:** the buyer proves their record to any lender.
8. **Rights in their own language:** English, Pidgin, Yoruba or Hausa, by text or voice.

### Onboarding: about 60 seconds, one fingerprint

1. The lender sends a WhatsApp link, which opens the Titlo web app. No app store.
2. The AI explains the contract aloud or as text: true total cost, hire-purchase price against cash price, illegal clauses, rights. The Fiber node downloads in the background meanwhile.
3. One fingerprint creates a JoyID wallet, signs the agreement on CKB and unlocks the phone's Fiber node.
4. Fund the account. The demo uses JoyID and a test naira token; production uses bank transfer or OPay through a licensed partner.
5. Pay day 1. The asset unlocks.

### Daily use

- Tap "Pay today", "3 days" or "1 week". It settles in about a second, riding time extends and the receipt is saved.
- The home screen shows "412 of 730 days · 56% · Protected".
- A bad week: the AI drafts a grace request, and the lender approves or declines in the app.

### When things go wrong

- **Lender-caused downtime:** the bike is in the lender's workshop, so that day's hold payment is cancelled and the money returns automatically.
- **Faulty product:** during the cooling-off window (default 7 days) payments sit in hold invoices. The buyer taps "Return product"; the holds cancel, all money returns, the device locks and the deposit releases. After the window, the lender sends a keysend refund of units paid minus fair use.
- **Lender refuses payment:** the attempt is signed and anchored as tender, and the controller's grace period keeps the asset running.
- **Dispute:** one tap produces the s.6 statement, the s.9 status and s.9(2) refund amount, an Evidence Act s.84(4) certificate and demand letters in four languages.

### Milestones

- **Crossing the threshold:** a Protected status cell is created on-chain; scanning the bike's QR shows "Court order required".
- **Completion:** the final payment releases the title (a Spore) and the deposit to the buyer's wallet, and the controller unlocks for good.
- **Sharing history:** the buyer sends a verifier link to a new lender, a union official or a lawyer.

### Other roles

- **Lender:** a dashboard of agreements, live collections, arrears and grace requests; automated invoicing; a verified investor export.
- **Union or scheme:** a read-only dashboard of riders, how many are Protected, and disputes.
- **POS agent (simulation):** the agent's screen pays for a cash customer, and the receipt goes to the rider as a QR code.

---

## Architecture

Every payment travels phone to hub to lender over Fiber; agreements, anchors, Protected status and the title live on CKB testnet.

```
┌──────────────────────────────────────┐   QR links   ┌───────────────────────────────────┐
│ Buyer phone · web app                │ ───────────▶ │ Simulated devices                 │
│ fiber-js Fiber node (browser, WSS)   │              │ Bike controller: offline hash check│
│ JoyID passkey wallet                 │              │ Solar device: OpenPAYGo codes     │
│ Receipt vault, passkey-encrypted(PRF)│              └───────────────────────────────────┘
└──────────────────────────────────────┘
        │ Fiber payments          └── signs, claims title ──▶ ┌───────────────────────────────────┐
        ▼                                                     │ CKB testnet (CCC SDK)             │
┌──────────────────────────────────────┐                      │ Agreement cell: x0, prices, N     │
│ Hub node · VPS                       │                      │ Weekly anchor cells               │
│ nginx WSS/TLS proxy for browsers     │                      │ Protected status cells            │
│ Routes CKB and test-naira payments   │                      │ Tender, dispute, return records   │
│ Optional route via public relay nodes│                      │ Title Spore + deposit (Titlo lock)│
└──────────────────────────────────────┘                      │ Test-naira xUDT                   │
        │ multi-hop, CKB or test naira                        └───────────────────────────────────┘
        ▼                                                          ▲                    ▲
┌──────────────────────────────────────┐   anchors, mints title    │                    │ reads receipts
│ Lender node + Titlo backend · VPS    │ ──────────────────────────┘                    │
│ Chain invoice engine (SHA-256)       │                                ┌───────────────────────────────────┐
│ Hold settle/cancel, keysend rebates  │                                │ AI service (advisory only)        │
│ OpenPAYGo codes, investor export API │                                │ Contract check, rights pack       │
└──────────────────────────────────────┘                                │ Returns helper, grace proposals   │
        │ serves dashboards                                             │ Voice: EN, Pidgin, Yoruba, Hausa  │
        ▼                                                               └───────────────────────────────────┘
┌──────────────────────────────────────┐
│ Web screens                          │
│ Public verifier with QR scan         │
│ Lender, investor and union dashboards│
│ POS agent mode (simulated)           │
└──────────────────────────────────────┘
```

**Stack:** Fiber fnn and fiber-js v0.10.1; CKB testnet with the CCC SDK (`@ckb-ccc/spore`, `@ckb-ccc/joy-id`); a Rust CKB script for the Titlo lock; a TypeScript backend; Next.js web apps; nginx with the stream module for WSS; the open-source OpenPAYGo token library; an LLM with text-to-speech for the AI; the MCP TypeScript SDK.

---

## Technical design

The Fiber payment preimage is the receipt: the lender cannot be paid without handing it over, and anyone can check it offline against a commitment on CKB.

### Hash-chain receipts

- The lender's backend generates a secret seed. The chain is x_N = H(seed), then each earlier link is x_(i-1) = SHA-256(x_i), down to x_0.
- x_0 is committed on-chain in the agreement cell.
- A payment for k units is a Fiber invoice with preimage x_(last+k), amount k × unit price and `hash_algorithm: sha256`. Fiber's default is ckb_hash, so this must be explicit.
- The invoice's payment hash is therefore x_(last+k-1), which links each payment to the chain.
- When the payment succeeds, `get_payment` returns `payment_preimage` to the payer.
- Holding x_j proves j units were paid: hash it j times and compare with x_0. SHA-256 cannot be reversed, so links cannot be forged.
- Invoices are generated on demand and priced for every link they reveal, so nobody can skip ahead.
- Fiber rejects any payment hash it has stored ("invoice already exists"), even after a cancel, so each link is used exactly once.

### Payment modes and refunds

| Mode | Fiber mechanism | Behaviour |
| --- | --- | --- |
| Instant units | Normal invoice with the chain preimage | Final, instant receipt |
| Conditional days | Hold invoice (payment_hash only; lender keeps the preimage) | Money is locked; the lender signs a day pass so the asset runs. At day end the lender settles if the asset was available, which releases the receipt. Lender-caused downtime: cancel, money returns. Lender does nothing: the hold expires, money returns |
| After a refund | Cancelled hashes are retired | The next invoice reveals one extra link and is priced for every link it reveals, so a refunded day never counts as paid. To confirm in the first test; fallback is fresh random hashes for holds |
| Faulty product, cooling-off window | Hold invoices for the first days (default 7, below Fiber's 14-day hold limit) | Product fine: the lender settles at window end and the days count. Faulty: the buyer taps Return, holds cancel, all money returns, the device locks, the deposit releases |
| Faulty product, after the window | Keysend with custom_records (agreement ID, reason) | Refund of units paid minus fair use; the deposit releases; the return is anchored on CKB |
| Rebates, overpayment, goodwill | Keysend with custom_records | Instant push refund, no chargebacks |
| Deposit | CKB cell under the Titlo lock | Releases to the buyer on x_N, or on agreed return with both signatures. The lender can claim it only after a timelock passes without completion |
| Statutory refund | Calculated from receipts plus anchors | The exact amount recoverable under s.9(2) |
| Refused payment | Buyer-signed tender record anchored on CKB | Counts as "paid or tendered"; the grace period keeps the asset running |

Fiber v0.10.1 limits checked in the source:

- `final_expiry_delta` must be between 16 hours and 14 days; invoice expiry has no maximum.
- A hold auto-cancels at the earlier of the invoice expiry and the payment's own expiry.
- A normal invoice cannot be cancelled once its preimage exists.
- At most 125 payments can be in flight per channel.

### On-chain layer (CKB testnet, CCC SDK)

- **Agreement cell:** agreement ID, lender public key, x_0, unit price, N, cash price, hire-purchase price, buyer address, lender signature. The disclosures become permanent and public.
- **Weekly anchor cell:** H(x_j ‖ salt) and j: a timestamped progress record that does not reveal the chain. It can also publish checkpoint links.
- **Title cell:** a Spore digital object minted by the lender at signing, under the Titlo lock. It releases to the buyer's fixed address when anyone submits x_N that hashes back to x_0, so front-running does not matter. Fallback: a 2-of-2 release cell with x_N proven off-chain.
- **Script cost:** the title check is about 1,460 SHA-256 hashes. CKB caps cycles per block (3.5 billion), not per transaction, so it fits. It will be measured in testing.
- **Protected cell:** created when the buyer submits x_j with j ≥ N/2 (or 3/5 for vehicles).
- **Tender, dispute and return records.**
- **Test naira token:** an xUDT on testnet, whitelisted on Titlo's nodes for Fiber token channels.

### Fiber network

- Three v0.10.1 nodes: the buyer's node runs in the browser (fiber-js); the hub runs on the VPS behind an nginx WSS/TLS proxy; the lender's node runs on the VPS.
- Routing is multi-hop (buyer to hub to lender). CKB payments can also route through Fiber's public testnet relay nodes; test-naira payments go only through Titlo's hub.
- Channels are funded externally straight from JoyID. The required shutdown script means money always closes back to the buyer's address, so the buyer has self-custody from day one.
- Currency: testnet CKB (the RUSD faucet is dead) plus the test-naira token. Production uses a licensed naira stablecoin; cNGN is not on CKB today.

### Onboarding and recovery

- **JoyID:** a passkey wallet with no seed phrase, keys managed by fingerprint or Face ID, already integrated in CCC.
- **Node key:** encrypted with the WebAuthn PRF extension, so the same passkey acts as the encryption key. Android has the broadest support through Google Password Manager passkeys; iOS works from 18.4.
- **Recovery:** the passkey syncs through Google. On a new phone, one fingerprint decrypts the backup of the node key, receipts and agreement. Channel state is never restored, because broadcasting an old state can be penalised: the old channel closes cooperatively and a fresh one opens. Proof of payment always survives.
- **Data size:** fiber-js measured at about 7.4 MB gzipped (16.6 MB raw). It downloads once, is cached by a service worker and loads while the buyer reads the contract.
- **Android-first:** smartphone ownership in Nigeria reached 75% in 2025, and about 88% of users are on Android.

### Devices

- **Bike controller (simulator):** stores only the last link, j, units per day, a timestamp and the lender's public key. It hashes up to about 2,000 times to verify a new link, accepts signed day passes, applies a grace period then locks, and unlocks permanently at j = N. It works offline; links arrive by QR, BLE or NFC.
- **Solar device (simulator):** accepts real OpenPAYGo codes that the backend generates after each Fiber payment. Each code carries a number of activation days the device verifies. The receipt is still the preimage.
- **Production hardware (roadmap):** a SHA-256 check added to GPS trackers with engine cut-off (₦15k–36k, plus about ₦6k to install), and existing OpenPAYGo devices.

### Public verifier

Paste a receipt or agreement ID, or scan the asset's QR. The verifier checks the chain against x_0 and the anchors, then shows paid, tendered and refunded totals, threshold status and the s.6 statement.

### AI (advisory only; never touches money or keys)

- **Contract checker:** s.3 disclosures, true cost against cash price, illegal clauses.
- **Rights pack:** s.6 statement, s.9 status and refund, s.84(4) certificate, letters.
- **Returns helper:** drafts the return request and checks the refund amount against receipts.
- **Voice** in English, Pidgin, Yoruba and Hausa.
- **Grace proposals** based on earnings.
- **Lender risk summaries** from verified data only.
- **Credit summary,** shared only by the buyer.

### Fiber and CKB features used

- **Fiber:** payments with a chosen preimage and SHA-256; preimage as receipt via `get_payment`; hold invoices (settle, cancel, expiry); keysend with `custom_records`; multi-hop routing; token (UDT) channels; the browser node (fiber-js); external funding; invoices signed by the node key.
- **CKB:** cells, a custom lock script, Spore, xUDT, JoyID, the CCC SDK.

This matches the unchecked item on Fiber's own roadmap: "programmable conditional payment: hold-invoice application protocols".

---

## MCP server and API

Titlo ships an MCP server and a documented REST API, so AI assistants, lender systems, unions and investors can read receipts and run workflows. Agents never hold buyer keys, and no tool moves a buyer's money without a fingerprint on the buyer's phone.

### Design rules

- **Three access levels:** public (verification, no key), buyer (session token from the app), lender (API key bound to the lender's registered key).
- **Money stays human-approved:** buyer-side tools only prepare invoices, returns and requests; the payment itself is confirmed in the app with the passkey.
- **Lender actions are capped:** settle, cancel and rebate tools obey per-key limits and write an audit record anchored on CKB.
- **Same core everywhere:** the MCP tools, the REST API and the web app call one service layer, so results never disagree.
- **Transport:** built with the official MCP TypeScript SDK; streamable HTTP for hosted use and stdio for local agents. Testnet only during the hackathon.

### MCP tools

| Tool | Access | Input | Returns |
| --- | --- | --- | --- |
| `titlo_verify_receipt` | Public | agreement_id, link | valid or not, units proven paid |
| `titlo_get_agreement` | Public | agreement_id | terms, x_0, cash and hire-purchase prices, N, status |
| `titlo_get_status` | Public | agreement_id | units paid, refunded, tendered; % complete; Protected; title released |
| `titlo_get_statement` | Buyer or lender | agreement_id, language | s.6 statement of payments |
| `titlo_check_contract` | Public | contract text or agreement_id | disclosures, true cost, illegal clauses |
| `titlo_request_invoice` | Buyer | agreement_id, units | Fiber invoice for k units, to confirm in the app |
| `titlo_request_return` | Buyer | agreement_id, reason | return case; holds cancelled or refund amount quoted |
| `titlo_request_grace` | Buyer | agreement_id, days, reason | grace request sent to the lender |
| `titlo_build_rights_pack` | Buyer | agreement_id, language | s.6 statement, s.9 status and refund, s.84(4) certificate, letters |
| `titlo_share_history` | Buyer | agreement_id, expires_at | time-limited verifier link |
| `titlo_create_agreement` | Lender | buyer address, asset, prices, N, unit, deposit | agreement cell, title Spore, deposit cell |
| `titlo_settle_day` | Lender | agreement_id, day | hold settled, receipt released |
| `titlo_cancel_day` | Lender | agreement_id, day, reason | hold cancelled, buyer refunded |
| `titlo_send_rebate` | Lender | agreement_id, amount, reason | keysend refund with custom_records |
| `titlo_list_arrears` | Lender | filter | agreements behind, grace requests, returns |
| `titlo_export_portfolio` | Lender | format (json, csv) | verified portfolio with receipt proofs |

**Resources:** `titlo://agreement/{id}`, `titlo://agreement/{id}/receipts`, `titlo://agreement/{id}/statement`.

**Prompts:** "Explain my contract", "Prepare my dispute pack", "Should I settle or cancel today's hold?" (lender, advisory only).

### REST API

Base path `/api/v1`, JSON over HTTPS, bearer authentication for buyer and lender routes.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /agreements/{id}` | Public | Agreement terms and on-chain references |
| `GET /agreements/{id}/status` | Public | Progress, Protected, title state |
| `POST /verify` | Public | Verify a receipt link against x_0 |
| `GET /agreements/{id}/statement` | Buyer, lender | s.6 statement |
| `POST /agreements/{id}/invoices` | Buyer | Create an on-demand invoice for k units |
| `POST /agreements/{id}/returns` | Buyer | Start a faulty-product return |
| `POST /agreements/{id}/grace` | Buyer | Request grace days |
| `POST /agreements/{id}/tender` | Buyer | Record a refused payment as tender |
| `POST /agreements/{id}/share` | Buyer | Create a verifier link |
| `POST /agreements` | Lender | Create an agreement |
| `POST /agreements/{id}/holds/{day}/settle` | Lender | Settle a hold |
| `POST /agreements/{id}/holds/{day}/cancel` | Lender | Cancel a hold (refund) |
| `POST /agreements/{id}/rebates` | Lender | Keysend rebate |
| `GET /portfolio/export` | Lender | Verified portfolio export |
| `GET /schemes/{id}/summary` | Union or scheme | Riders, Protected count, disputes |

**Webhooks** (signed with the lender's secret): `payment.received`, `hold.settled`, `hold.cancelled`, `hold.expired`, `return.requested`, `tender.recorded`, `protected.reached`, `title.released`.

**Errors:** one JSON shape, `{ "error": { "code", "message", "details" } }`, with codes such as `invoice_exists`, `hold_expired`, `not_authorised`, `limit_exceeded`.

### Documentation shipped

- An OpenAPI 3.1 file generated from the same schemas the server validates against.
- An MCP tool reference: each tool's JSON input and output schema, access level and an example call.
- A quick-start: connect an MCP client (for example Claude Desktop) to the testnet server, then verify a receipt and read a statement in three calls.
- curl examples for every REST route, and a webhook signature guide.
- A page in the repository's docs folder and on the hosted site.

---

## Security, fraud and technical risks

Every known abuse is closed by design, and each technical risk has a mitigation or a fallback.

### Fraud and abuse

| Threat | Defence |
| --- | --- |
| Stolen phone | Secrets are bound to one agreement and controller, encrypted with the passkey, and need the biometric to open |
| Fake lender | The agreement cell must be signed by a registered lender key |
| Replayed receipt | The controller only accepts links beyond j_last |
| Skipping ahead | Invoices are priced for every link they reveal |
| Lender withholding invoices | The refusal is recorded as tender; the grace period keeps the asset running |
| Lender ignoring holds or returns | Holds expire and the buyer is refunded automatically |
| Lender refusing to hand over the title | Impossible: the title is released on-chain by x_N |
| Lender tampering with records | x_0 and the anchors are public and permanent |

### Technical risks (checked in the Fiber v0.10.1 source)

| Risk | Mitigation |
| --- | --- |
| 30-second peer timeout (`PEER_CHANNEL_RESPONSE_TIMEOUT`): a phone that vanishes mid-update gets its channel force-closed | The payment screen stays up until status is Success; the app reconnects automatically |
| 125 payments in flight per channel | Holds are spread across channels |
| Liquidity | The hub is sized for daily volume; the lender rebalances |
| Always-online nodes | The hub plus a watchtower now; a hosted LSP (Fiber v0.11+) later |
| Browsers cannot use raw P2P | nginx WSS/TLS on the VPS (needs a domain or an sslip.io hostname) |

### To confirm in the first tests

- fiber-js performance on low-end Android.
- JoyID signing for external funding inside the app.
- The cooperative-close recovery path.
- The cycle cost of the title script.
- The chain-hash approach for hold invoices.

---

## Legal and regulation

Titlo is non-custodial software that produces court-ready evidence; real money moves only through licensed partners.

### Legal

- **Evidence:** receipts and anchors are electronic evidence under Evidence Act 2011 s.84. Proof can be oral or by an s.84(4) certificate (Dickson v Sylva, 2016). The app generates the certificate.
- **Hire-Purchase Act:** the product is built around s.3 (disclosures), s.6 (statement of payments) and s.9 (repossession limits and refunds).

### Regulation

- **Non-custodial:** Titlo never holds money. The buyer's node, keys and channels live on the buyer's phone. The CBN's Regulations for Non-Security Virtual Assets (5 Nov 2026) require a licence for wallets and payment services and recognise self-custody.
- **Licence fit:** a PSSP licence would not fit anyway; it cannot hold customer funds and needs about ₦100M capital.
- **Launch path:** a licensed partner, a licensed naira stablecoin, and the CBN regulatory sandbox's virtual-asset track (opened 12 Aug 2026).
- **Hackathon:** testnet only. Mainnet waits for a partner and a security audit. The rules do not require mainnet: a hosted UI plus a video, with a local node shown in the video, is acceptable.

---

## Business model, go-to-market and competition

Titlo copies Angaza's proven model — a share of every payment processed plus licensing — and adds revenue from verified data.

### Revenue

| Stream | Payer |
| --- | --- |
| About 1% of collections | Lender |
| Licence per controller or device | Lender |
| Verified repayment data feed | Debt investors, securitisers |
| Per-check fee to verify a buyer's history | Other lenders |
| Scheme licensing | ELRA-style government programmes |

### Go-to-market

1. NATOMORAS riders (demand side).
2. The ELRA leasing scheme, which tracks bikes but cannot prove payments.
3. Lenders: MAX, Gozem, LagRide, FairMoney and small okada lenders.
4. Solar and PAYGo companies through the OpenPAYGo-compatible tier.
5. Debt investors.
6. Kenya and Uganda (Watu, Mogo, Tugende).

### Competition and prior art

| Existing approach | What it lacks |
| --- | --- |
| OpenPAYGo Token | Codes issued by the server; no proof for the customer |
| L402 | Pay-per-API; no ownership or refunds |
| Watu's blockchain use | Vehicle tracking only |
| Angaza | Software only; records held by the lender |
| Whive | A blockchain PAYGo experiment, not a receipt system |

No Lightning- or blockchain-based system turns instalment payments into receipts and ownership. In this hackathon (about 90 entries checked), nobody touches asset finance; other entries cover per-minute metering, bills, remittance, savings groups, pay on delivery and agent payments.

---

## Hackathon fit and idea comparison

Titlo scored 465 on the idea-forge rubric, about 95 points ahead of the next idea. There are no formal tracks; all entries are judged together.

- **Best-matching example areas:** metered services and pay-as-you-go access (the organisers' own demo is "Charge as you go" EV charging), plus merchant checkout and commerce.
- **Published judging criteria (no weights):** functional completeness; user flow and experience; relevance to Fiber Network and CKB; technical soundness; user friendliness; market viability; documentation quality; practical usefulness; potential for further development.
- **Advisors:** VCs from BlockDev, MDI Venture and BRI Venture, so the business model matters.
- **Solo entry:** the Best Team prize and post-hackathon support require a team.

### Rubric scores

Axes mapped to the published criteria: buildability (35) covers functional completeness and technical soundness; WOW and story (25) covers user flow and friendliness; fit (20) covers relevance to Fiber and CKB, market viability and usefulness; novelty (20) is scored against the real entrants.

| Idea | Build ×35 | WOW ×25 | Fit ×20 | Novelty ×20 | Total |
| --- | --- | --- | --- | --- | --- |
| Titlo (pay-to-own receipts) | 4 | 5 | 5 | 5 | 465 |
| Fulfil (pay for results) | 5 | 3 | 4 | 2 | 370 |
| Surety (hospital, rent, funeral) | 3 | 4 | 4 | 4 | 365 |
| QuickFix (per-minute experts) | 5 | 3 | 4 | 1 | 350 |
| AI payment firewall | 5 | 3 | 4 | 1 | 350 |
| Airshare (sell internet) | 3 | 4 | 4 | 3 | 345 |
| WattShare (power increments) | 4 | 3 | 5 | 1 | 335 |
| Ajo, pay on delivery, group pools, remittance, wages, bills, cash-out | 5 | 3 | 4 | 1 | about 350 |

### Why Titlo beats the runners-up

- **Against Fulfil:** hold-then-cancel already ships in fiber-meter, and fair exchange in BondStream and Keydrop. "Passed the check" needs a trusted judge, while Titlo's receipt proves itself mathematically. Titlo also has real victims, real numbers and a law behind it.
- **Against Surety:** large, long holds fight Fiber's 14-day cap, channel liquidity and the 125-payment limit, and a real version needs hospitals and landlords on board. Titlo needs one lender and simulators.
- **Against metering entries and the EV demo:** Titlo wins on relevance to Fiber (preimage receipts, holds, keysend, token channels and the browser node are central) and on market viability (a named market and a proven SaaS model). It ties on functional completeness only if the core scope ships.

---

## Main build and roadmap

Everything buildable now goes in the main build; anything needing partners, licences, hardware or a newer Fiber release goes on the roadmap.

### Main build

| Area | What ships |
| --- | --- |
| Fiber | Three nodes (browser fiber-js, hub with WSS, lender); chain receipts; holds with settle, cancel and expiry; keysend rebates; test-naira token channels |
| CKB | Agreement, anchor, Protected, tender and return records; title Spore and deposit under the Titlo lock (2-of-2 fallback); test-naira xUDT |
| Buyer app | WhatsApp-link onboarding, JoyID, PRF key encryption, recovery; pay flows, progress bar, Protected badge; grace requests, faulty-product returns, dispute pack, history sharing |
| Simulators | Bike controller; solar device that accepts real OpenPAYGo codes |
| AI | Contract checker, rights pack, returns helper, four-language voice, grace proposals |
| MCP server and API | 16 MCP tools, 3 resources, 3 prompts; REST API with webhooks; OpenAPI 3.1 file, tool reference, quick-start and curl examples |
| Other screens | Public verifier with QR; lender dashboard; investor export and verification API; union or scheme dashboard; POS agent mode (labelled as a simulation) |

### Build priority

1. **Must:** nodes and a real payment, receipts, holds and refunds, faulty-product return, verifier, bike simulator, JoyID onboarding, agreement and Protected cells, MCP server with public and buyer tools, API documentation.
2. **Should:** title release script, test-naira token, AI with voice, lender MCP tools and webhooks.
3. **Could:** OpenPAYGo solar demo, investor export, union dashboard, agent mode.

### Roadmap

| Item | Why it waits |
| --- | --- |
| Real naira rails | Needs a licensed stablecoin partner and the CBN sandbox |
| OpenPAYGo on physical devices | Needs a solar manufacturer partner |
| Tracker firmware | Needs real GPS tracker hardware |
| Live ELRA/NATOMORAS pilot | A business partnership |
| Real POS-agent cash payments | Agents must work through one licensed principal since Apr 2026 |
| Hosted LSP for sleeping phones | Only in Fiber v0.11 pre-release |
| Kenya and Uganda | Needs local law packs and lenders |
| Mainnet launch | After a licensed partner and a security audit |

---

## Demo and submission

The money shot is the final payment on a phone: the title and deposit land in the buyer's wallet on-chain, and the bike unlocks for good.

- **Deliverables:** a hosted web UI, a demo video, documentation and a repository (private allowed). Mocked parts are labelled.
- **Needed to start:** a WSS hostname for the VPS (a domain, or a free sslip.io name), the VPS operating system, and the go-ahead to build.

### Demo video

1. WhatsApp link, then fingerprint onboarding.
2. Pay in naira; the bike unlocks.
3. Lender-caused downtime day; automatic refund.
4. Solar kit arrives faulty on day 2; the buyer taps Return and the money comes back.
5. Rebate by keysend.
6. Jump to day 365: Protected, shown by scanning the QR.
7. The lender refuses payment; tender is recorded.
8. Final payment: title and deposit move to the buyer on-chain.
9. A solar device unlocks with an OpenPAYGo code on the same engine.
10. Verifier, dispute pack read aloud in Pidgin, lender and investor views; then an AI assistant connected over MCP verifies a receipt and reads the statement.

---

## Sources

- [Hackathon announcement and rules](https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371)
- [Fiber Network source, v0.10.1](https://github.com/nervosnetwork/fiber)
- [fiber-js: run a Fiber node in the browser](https://fiber-docs-9gt8fjy92-ckba-team.vercel.app/docs/quick-start/run-a-node/fiberjs)
- [Spore protocol in CCC](https://ckbfansdao-ccc.netlify.app/docs/guides/spore-protocol)
- [JoyID in CCC](https://ckbfansdao-ccc.netlify.app/en/docs/packages/wallet-integrations/joy-id)
- [CKB cycle limits](https://docs.nervos.org/docs/getting-started/how-ckb-works)
- [OpenPAYGo Token](https://enaccess.github.io/OpenPAYGO-docs/docs/openpaygo-token/introduction)
- [WebAuthn PRF support](https://www.corbado.com/blog/passkeys-prf-webauthn)
- [KPMG Nigeria Smartphone Study](https://technext24.com/eqb6)
- [M-KOPA repayment data](https://techcabal.com/?p=190548)
- [CGAP on PAYGo data sharing](https://cgap.org/sites/default/files/publications/2019_11_Focus_Note_Paygo_Two_Sisters_1.pdf)
- [Nigeria POS agent network](https://www.mexc.com/news/246780)
