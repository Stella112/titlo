# Titlo — Full Product Description

*As of 18 Dec 2026 · Maris · v5: matched to the build; law and market figures checked against sources. What is tested is in [status.md](status.md)*

---

## Position and target architecture

Titlo's innovation is not asset financing, AI contract analysis, device activation or blockchain payments on their own. It is connecting them into one verifiable financing lifecycle, where customers keep their own evidence and financiers get better operating infrastructure. This document is the target architecture; the submission separates what is tested from what is simulated or on the roadmap.

### One engine, six modules

| Module | What it does |
| --- | --- |
| Titlo Pay | Fiber repayments, conditional settlement, refunds and reconciliation |
| Titlo Proof | Signed receipts, hash-chain credentials, CKB checkpoints, ownership passports |
| Titlo Shield | AI contract auditing, affordability, grace requests, rights assistance |
| Titlo Care | Maintenance, downtime, warranties and returns |
| Titlo Connect | Device adapters, REST API, MCP server, webhooks |
| Titlo Capital | Consent-based repayment history, portfolio reporting, receivables analytics |

- **Sectors (target):** mobility, solar and energy, consumer electronics, small business equipment, agriculture, healthcare, construction and education. **The hackathon demo shows one engine with two configurations: bike and solar.**
- **Financing models:** hire purchase, lease-to-own, fixed instalments, PAYGo. Built today: fixed daily instalments. Revenue-linked and seasonal repayments are roadmap.
- **Three commercial models on one engine:** pay to own (instalments toward ownership), pay to use (metered access to productive equipment: kWh, operating hours, km, data) and pay for availability (conditional payments tied to agreed service availability). Pay to use (with a simulated meter) and pay for availability (a care plan of held steps) are built and tested on testnet.
- **Safety rules:** never disable a moving vehicle; never disable healthcare equipment for arrears; physical controllers stay simulated until safety and legal validation.

---

## Identity

Titlo turns every instalment payment into proof of ownership. People buying a bike, car, solar kit or phone pay over Fiber Network. Each payment unlocks the asset instantly and gives the buyer a receipt kept on their own phone, which anyone can check against the agreement on CKB. The lender creates the receipt chain, so a receipt counts together with the lender-signed log, not alone.

Payments held for lender-caused downtime or a faulty product return automatically if they are cancelled or expire before settlement; after settlement, refunds are voluntary payments by the lender. At the final payment, the digital title record and the deposit move to the buyer on-chain under rules the lender cannot override. The digital title is evidence supporting the ownership process, not a legally registered vehicle title.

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
| Seizure near completion | In 2024 a Kenyan parliamentary committee summoned five motorcycle financiers, including Watu and Mogo, over repossessions from riders who had almost finished paying. Watu rejects the allegations |
| Overpaying | Okada riders repay up to 3x the bike's value |
| Billing disputes | Moove's help centre has articles titled "Driver is charged the remittance even after returning the vehicle" and "Effective Days Calculation" |
| Ownership withheld | Kenyan riders finish paying and never receive their logbooks |
| Lender exit | Moove drivers were reported to pay about ₦9,400/day for an S-Presso over 48 months; one said he was asked for a further ₦100k after he finished. On leaving Nigeria (8 Oct 2026) it announced transferring about ₦35bn of vehicles to eligible drivers. Eligibility rested on Moove's own records, which shows why portable, verifiable repayment records matter |
| Locked despite paying | M-KOPA devices lock even after recent payments |
| State response | In April 2026 ELRA, with NATOMORAS, launched a federal leasing scheme to end exploitative hire purchase. It tracks bikes but has nothing that proves payments |

### The law protects buyers who cannot prove anything

Nigeria's Hire-Purchase Act (Cap H4), compared with the published text on 18 December 2026, not by a lawyer:

- **s.1, who is covered:** motor vehicles at any price. Other goods are covered only up to a hire-purchase price of ₦2,000, so **a solar kit or phone is probably not covered**. For those goods Titlo shows progress and proof, and does not claim the Act's protection.
- **s.2:** before the agreement, the owner must state the cash price in writing. The signed agreement must also show the hire-purchase price, the instalments and the deposit.
- **s.3:** some terms are void, such as one that lets the owner enter premises to take the goods.
- **s.6:** on a written request with 20 kobo for expenses, the buyer must get a copy of the agreement and a signed statement of payments within 14 days. While a lender fails without reasonable cause, it cannot enforce the agreement; after a month it is an offence.
- **s.9:** once the relevant proportion is paid or tendered (three-fifths for motor vehicles), the owner must go to court to take the goods back. If the owner does not, the agreement ends and the buyer can recover everything paid. Exceptions: after three unpaid instalments the owner may store a vehicle until the court decides (s.9(5)), and the section does not apply if the buyer ended the agreement (s.9(3)).

### Lenders lose too

- Collections are expensive and disputes are constant.
- Research by MAF Lab, quoted by Acumen (2026), found that only 51% of PAYGo customers fully repay within 1.5x the planned term.
- Debt is hard to raise without verifiable data. Goldfinch's $5M loan to Tugende Kenya defaulted; the lender's side found that $1.9M had been moved to its Ugandan parent without authorisation.

### Credit history is held captive

M-KOPA treats every repayment as a data point in its own credit profile. CGAP (2019) asked independent PAYGo firms whether they would offer microfinance loans to customers who had finished paying; they refused, partly to keep their best customers. A rider who paid perfectly for four years leaves with no record.

Offline activation already exists (OpenPAYGo), but buyers still lack portable, independently checkable repayment evidence. Titlo combines payment-linked credentials, portable repayment evidence, conditional downtime protection and verifiable agreements.

---

## Users and stakeholders

Lenders, investors and schemes pay for Titlo; buyers use it free.

| Group | Type | What Titlo gives them |
| --- | --- | --- |
| Okada and keke riders | Primary user | Instant unlock, proof, legal protection, title |
| Ride-hailing drivers | Primary user | The same, plus downtime refunds |
| Solar and PAYGo households (Sun King ~10M customers; M-KOPA 4.8M in Kenya) | Primary user | Proof, fair locking, refunds, faulty-product returns, ownership |
| Buyers of phones, appliances and tools (sewing machines, generators, pumps) | Primary user | The same engine |
| Asset lenders (MAX: says it has deployed over $56M, with over 20,000 drivers now owners, and is profitable in Nigeria; Gozem 7k+ vehicles; LagRide 3,500 cars; small okada lenders) | Paying customer | Cheap instant collection, no disputes, automatic lock and unlock, a portfolio investors trust |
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
3. **Held payments you can get back** for lender-caused downtime and faulty products: before settlement, held money returns when the lender cancels or the hold runs out, and the app waits for confirmed recovery. After settlement, refunds are voluntary lender payments, tracked until received.
4. **Protection anyone can check:** "Protected" once three-fifths of a motor vehicle is paid. Other goods show the mark at half as a progress sign, without the Act's protection.
5. **A digital title that releases itself:** the title record and deposit release on-chain to the buyer's fixed address.
6. **Refused payments leave evidence:** a refused attempt is signed and recorded as payment-attempt evidence.
7. **Portable history, with consent:** the buyer chooses what to share, from a summary to full receipts.
8. **Rights in their own language:** English, Pidgin, Yoruba or Hausa, by text or voice.

### Onboarding: about 60 seconds, one fingerprint

1. The lender sends a WhatsApp link, which opens the Titlo web app. No app store.
2. The AI explains the contract aloud or as text: true total cost, hire-purchase price against cash price, illegal clauses, rights. The Fiber node downloads in the background meanwhile.
3. One fingerprint creates a JoyID wallet, signs the agreement on CKB and unlocks the phone's Fiber node.
4. Fund the account. The demo uses JoyID and a test naira token; production uses bank transfer or OPay through a licensed partner.
5. Pay day 1. The asset unlocks.

### Daily use

- Tap "Pay today", "3 days" or "1 week". It settles in about a second, riding time extends and the receipt is saved.
- The home screen shows "450 of 730 days · 62% · Protected" (a bike is a motor vehicle, so the threshold is 60%).
- A bad week: the AI drafts a grace request, and the lender approves or declines in the app.

### When things go wrong

- **Lender-caused downtime:** the bike is in the lender's workshop, so the lender cancels that day's held payment and the app confirms when the money is back.
- **Faulty product:** during the cooling-off window (default 7 days) payments sit in hold invoices. The buyer taps "Return product"; the holds cancel, the held money returns, the device locks and the deposit releases. After the window, the lender may send a keysend refund of units paid minus fair use; the app shows "Recovery pending" until it arrives.
- **Lender refuses payment:** the attempt is signed and anchored as payment-attempt evidence, and the controller's grace period keeps the asset running.
- **Dispute:** one tap produces an s.6 request plus a draft statement for the lender's signature, the s.9 status and s.9(2) refund estimate, a draft Evidence Act s.84(4) certificate for human certification, and letters in four languages.

### Milestones

- **Crossing the threshold:** a Protected status cell is created on-chain; scanning the bike's QR shows "Court order required".
- **Completion:** the final payment releases the digital title record (a Spore) and the deposit to the buyer's wallet, and the controller unlocks for good.
- **Sharing history:** with the buyer's consent, a verifier link goes to a new lender, a union official or a lawyer.
- **Third-party payer:** a family member or payment agent can pay an invoice; the credit lands on the buyer's agreement.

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
│ Routes CKB and test-naira payments   │                      │ Payment-attempt, dispute, return records   │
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

### Hash-chain receipts (domain-separated)

- The lender's backend generates a secret seed. The chain uses a Titlo-specific hash: titloHash(x) = SHA-256("TITLO/chain/v2" ‖ x). The last link ties in the agreement: x_N = SHA-256("TITLO/seed/v2" ‖ seed ‖ agreement_id). Each earlier link is x_(i-1) = titloHash(x_i), down to x_0.
- x_0 is committed on-chain in the agreement cell.
- A payment for k units is a Fiber invoice that releases x_(last+k), masked as described below, with amount k × unit price and `hash_algorithm: sha256`. Fiber's payment hash is a plain SHA-256 of the masked value, which is not a chain link, so an unpaid invoice reveals nothing that advances progress. (An earlier design used plain SHA-256 for both and leaked k−1 unpaid units per invoice; the domain separation fixes it.)
- When the payment succeeds, `get_payment` returns `payment_preimage` to the payer: the lender's node only releases the credential when paid.
- Holding x_j shows j units were paid: apply titloHash j times and compare with x_0. The lender knows x_N from the start, so a credential is lender-released, payment-linked evidence, read together with the signed receipt log.
- Invoices are generated on demand and priced for every link they reveal, so nobody can skip ahead.
- Fiber rejects any payment hash it has stored ("invoice already exists"), even after a cancel, so each hash is used once.

### Invoices that never leak or block

- Only one chain-advancing invoice is open per agreement at a time.
- Each invoice carries a fresh nonce, and its Fiber preimage is the chain link masked with a pad: preimage = x_(last+k) XOR SHA-256("TITLO_PAD_V1" ‖ agreement_id ‖ nonce). After paying, the buyer removes the pad and holds x_(last+k).
- An unpaid invoice shows only SHA-256(preimage). If it expires, the replacement uses a new nonce and so a new payment hash, avoiding Fiber's "invoice already exists" rejection. Expired and late payments are reconciled before a replacement is issued.

### Append-only ledger

- Integer base units, an idempotency key on every write, and explicit allocations: ownership, deposit, refunds and rebates. Maintenance and fee entries exist in the format, but nothing uses them yet.
- Refunds are new events; historical evidence is never deleted.
- Each signed receipt binds the agreement version, payment hash, amount, allocation, sequence number, previous receipt hash and timestamp.
- Device credentials bind agreement, asset, device, policy version, validity window and a monotonic sequence, so old or replayed credentials are rejected.
- Nothing personal or secret goes on-chain: anchors are salted commitments, and disclosure is selective and consented.

### Three separate records

| Record | What it holds | Why separate |
| --- | --- | --- |
| Payment receipts | Append-only events: paid, held, settled, cancelled, expired, refunded, rebated, attempt refused | Permanent history, including money that later went back |
| Ownership ledger | Reconciled units that count toward ownership | A refund after settlement debits it, even though the buyer keeps the old credential |
| Device access | Signed passes: agreement, device, valid-until, nonce | Expiring, replay-protected permission to use the asset |

### Payment modes and refunds

| Mode | Fiber mechanism | Behaviour |
| --- | --- | --- |
| Instant units | Normal invoice with the chain preimage | Final, instant receipt |
| Conditional days | Hold invoice with a fresh random payment hash (lender keeps the preimage) | Money is locked; the lender signs a day pass so the asset runs. At day end the lender settles if the asset was available; the backend then reconciles and issues the chain credential. Lender-caused downtime: cancel, held money returns. Lender does nothing: the hold expires, held money returns |
| Faulty product, cooling-off window | Hold invoices for the first days (default 7, below Fiber's 14-day hold limit) | Product fine: the lender settles at window end and the days count. Faulty: the buyer taps Return, holds cancel, all money returns, the device locks, the deposit releases |
| Faulty product, after the window | Keysend with custom_records (agreement ID, reason) | A voluntary lender refund of units paid minus fair use; the ownership ledger is debited; "Recovery pending" until it arrives; the return is anchored on CKB |
| Rebates, overpayment, goodwill | Keysend with custom_records | Push refund by the lender; not guaranteed without funded collateral |
| Deposit | CKB cell under the Titlo lock | Releases to the buyer on x_N, or on agreed return with both signatures. New agreements have no path for the lender to take it alone |
| Statutory refund | Calculated from receipts plus anchors | For motor vehicles: an estimate of the amount recoverable under s.9(2), for a lawyer or court to confirm |
| Refused payment | Buyer-signed payment-attempt record anchored on CKB | Evidence of the attempt, not automatic legal tender; the grace period keeps the asset running |

Fiber v0.10.1 limits checked in the source:

- `final_expiry_delta` must be between 160 minutes (`MIN_TLC_EXPIRY_DELTA`) and 14 days; invoice expiry has no maximum.
- Invoice expiry, TLC expiry, cancellation and confirmed recovery are different events and are shown separately.
- A hold auto-cancels at the earlier of the invoice expiry and the payment's own expiry.
- A normal invoice cannot be cancelled once its preimage exists.
- At most 125 payments can be in flight per channel.

### On-chain layer (CKB testnet, CCC SDK)

- **Agreement cell:** agreement ID, lender public key, x_0, unit price, N, cash price, hire-purchase price, buyer address, lender signature. The disclosures become permanent and public.
- **Weekly anchor cell:** H(x_j ‖ salt) and j: a timestamped progress record that does not reveal the chain. It can also publish checkpoint links.
- **Title cell:** a Spore digital object minted by the lender at signing, under the Titlo lock. Release is two-step. Fast path: x_N plus the lender's signed completion authorisation (reconciled units = N, no open disputes). If the lender stays silent, x_N moves the title and deposit into a completion-pending cell with a challenge window; the lender can stop it only by publishing a signed refund or dispute record showing reconciled units below N; after the window the buyer finalises. Every path keeps the same Spore ID and pays the deposit to the buyer's fixed address. Buyer + lender signatures cover agreed settlements. There is no lender-only reclaim path. Tests cover wrong destination, swapped Spore, short deposit and premature release. Fallback: a 2-of-2 release cell with x_N proven off-chain.
- **Script cost:** the title check is about 1,460 SHA-256 hashes. CKB caps cycles per block (3.5 billion), not per transaction, so it fits. It will be measured in testing.
- **Protected cell:** created when reconciled progress reaches N/2 (or 3/5 for motor vehicles). It holds a salted commitment to x_j and a lender-signed ownership statement, never the raw credential.
- **Payment-attempt, dispute and return records.**
- **Test naira token:** an xUDT on testnet, whitelisted on Titlo's nodes for Fiber token channels. It is labelled "tNGN (testnet), not redeemable"; cNGN compatibility is unverified.

### Fiber network

- Three v0.10.1 nodes: the buyer's node runs in the browser (fiber-js); the hub runs on the VPS behind an nginx WSS/TLS proxy; the lender's node runs on the VPS. The live demo falls back to three native nodes if the browser path fails.
- Routing is multi-hop (buyer to hub to lender). CKB payments can also route through Fiber's two public testnet relays: tested on 18 December with a real instalment in 2.0 s, over test channels closed afterwards. Test-naira payments go only through Titlo's hub.
- Channels are funded externally straight from JoyID. The required shutdown script means money always closes back to the buyer's address, so the buyer has self-custody from day one.
- Currency: testnet CKB (the RUSD faucet is dead) plus the test-naira token. Production uses a licensed naira stablecoin; cNGN is not on CKB today.

### Onboarding and recovery

- **JoyID:** a passkey wallet with no seed phrase, keys managed by fingerprint or Face ID, already integrated in CCC.
- **Node key:** encrypted with the WebAuthn PRF extension, so the same passkey acts as the encryption key. Android has the broadest support through Google Password Manager passkeys; iOS works from 18.4.
- **Recovery:** the passkey syncs through Google. On a new phone, one fingerprint decrypts the backup of the node key, receipts and agreement. Stale channel state is never broadcast, because an old state can be penalised: the restore procedure closes the old channel with the hub and opens a fresh one, and must be tested before it is claimed. A watchtower guards against revoked states but does not replace a valid backup. Proof of payment survives.
- **Browser isolation:** fiber-js uses SharedArrayBuffer, so its page needs Cross-Origin-Opener-Policy `same-origin` and Cross-Origin-Embedder-Policy `require-corp`. These can break the JoyID popup, so JoyID opens on separate pages without those headers.
- **Data size:** fiber-js measured at about 7.4 MB gzipped (16.6 MB raw). It downloads once, is cached by a service worker and loads while the buyer reads the contract.
- **Android-first:** smartphone ownership in Nigeria reached 75% in 2025, and about 88% of users are on Android.

### Devices

- **Bike controller (simulator):** stores only the last link, j, units per day, a timestamp and the lender's public key. It hashes up to about 2,000 times to verify a new link, accepts signed day passes, applies a grace period then locks, and unlocks permanently only on a signed completion authorisation or a finalised on-chain title, never from a credential reaching N alone. It works offline. In the demo, passes arrive by QR code or inside the page; Bluetooth and NFC are roadmap.
- **Solar device (simulator):** accepts real OpenPAYGo codes that the backend generates after each Fiber payment. Each code carries a number of activation days the device verifies. The receipt is still the preimage.
- **Production hardware (roadmap):** a SHA-256 check added to GPS trackers with engine cut-off (₦15k–36k, plus about ₦6k to install), and existing OpenPAYGo devices.

### Public verifier

Paste a receipt or agreement ID, or scan the asset's QR. The verifier runs locally in the browser, checks the chain against x_0 and the anchors, and shows paid, refunded and attempted totals and threshold status. Detailed history is shown only when the buyer has shared it.

### AI (advisory only; never touches money or keys)

- **Contract auditor:** upload an unseen agreement; the AI extracts the clauses, independently calculates the financing cost, compares it with the signed figures, flags inconsistent charges and illegal clauses, and proposes a correction with evidence.
- **Rights pack:** s.6 request and draft statement, s.9 status and refund estimate, draft s.84(4) certificate for human certification, letters.
- **Returns helper:** drafts the return request and checks the refund amount against receipts.
- **Payment reconciliation and affordability:** explains why a balance looks wrong; proposes repayments that fit real earnings.
- **Voice** in English, Pidgin, Yoruba and Hausa (Igbo is roadmap). No native speaker has checked the translations yet.
- The AI never changes balances, moves funds or decides legal rights.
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
| `titlo_get_status` | Public | agreement_id | units paid, refunded, attempted; % complete; Protected; title released |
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
| `POST /agreements/{id}/attempts` | Buyer | Record a refused payment attempt as evidence |
| `POST /agreements/{id}/share` | Buyer | Create a verifier link |
| `POST /agreements` | Lender | Create an agreement |
| `POST /agreements/{id}/holds/{day}/settle` | Lender | Settle a hold |
| `POST /agreements/{id}/holds/{day}/cancel` | Lender | Cancel a hold (refund) |
| `POST /agreements/{id}/rebates` | Lender | Keysend rebate |
| `GET /portfolio/export` | Lender | Verified portfolio export |
| `GET /schemes/{id}/summary` | Union or scheme | Riders, Protected count, disputes |

**Webhooks** (signed with the lender's secret): `payment.received`, `hold.settled`, `hold.cancelled`, `hold.expired`, `return.requested`, `attempt.recorded`, `protected.reached`, `title.released`.

**Errors:** one JSON shape, `{ "error": { "code", "message", "details" } }`, with codes such as `invoice_exists`, `hold_expired`, `not_authorised`, `limit_exceeded`.

### Paid AI audit for agents and developers (built, testnet)

Developers, other lenders' systems and AI agents can pay per contract audit over Fiber. A call without payment returns HTTP 402 with a hold invoice. The agent pays, the money is held, and Titlo runs the audit. A successful audit settles the payment and returns the report with a signed receipt; a failed audit cancels the invoice and the held money returns. One payment hash buys one audit, and agent spending follows per-key caps and allowlists. A TypeScript client (`@titlo/sdk`, in this repository, not on npm) handles the 402, payment and retry. This adds a per-audit revenue line alongside the share of collections.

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
| Lender withholding invoices | The refusal is recorded as payment-attempt evidence; the grace period keeps the asset running |
| Lender ignoring holds or returns | Unsettled holds expire and the held money returns automatically |
| Lender refusing to release the digital title | The challenge-window path releases it to the buyer's fixed address unless the lender proves, with signed records, that repayment is incomplete |
| Lender tampering with records | x_0 and the anchors are public and permanent |
| Leaking unpaid progress | Domain-separated chain hash: an invoice's payment hash is not a chain link |
| Refund leaves an old credential | The ownership ledger is debited on refund; the credential alone is not the ledger |
| Privacy | Verification runs locally; sharing history needs the buyer's consent |

### Technical risks (checked in the Fiber v0.10.1 source)

| Risk | Mitigation |
| --- | --- |
| 30-second peer timeout (`PEER_CHANNEL_RESPONSE_TIMEOUT`): a phone that vanishes mid-update gets its channel force-closed | The payment screen stays up until status is Success; the app reconnects automatically |
| 125 payments in flight per channel | Short rolling holds (at most two care steps at once) and a channel-risk report. Spreading holds across channels is roadmap |
| Liquidity | The hub is sized for daily volume; the lender rebalances |
| Always-online nodes | A watchtower beside the hub for the prototype (shared failure domain); an independently operated watchtower and a hosted LSP (Fiber v0.11+) for production |
| Holds near expiry | Settlement cutoffs, TLC-expiry monitoring, recovery reconciliation and a channel-risk report; 24 h / 72 h policy validated on real routed payments |
| Channel capacity | Monitor negotiated TLC limits, directional liquidity and outstanding conditional value; 125 in flight is a ceiling, not usable capacity |
| Compromised agent or backend | App-layer role checks, refunds only to the buyer's registered node, amount caps, idempotency and audit logs on top of scoped RPC tokens |
| Browsers cannot use raw P2P | nginx WSS/TLS on the VPS (needs a domain or an sslip.io hostname) |

### To confirm in the first tests

- fiber-js performance on low-end Android.
- JoyID signing for external funding inside the app.
- The cooperative-close recovery path.
- The cycle cost of the title script.
- The unpaid-invoice leak test and the title script's malicious-output tests.
- JoyID under cross-origin isolation headers.

---

## Legal and regulation

Titlo is non-custodial software that produces court-ready evidence; real money moves only through licensed partners.

### Legal

- **Evidence:** receipts and anchors are electronic records under Evidence Act 2011 s.84. Proof can be oral or by an s.84(4) certificate (Dickson v Sylva, 2016). The app drafts the certificate for a responsible person to sign; admissibility is for the court.
- **Hire-Purchase Act:** the product is built around s.2 (disclosures), s.6 (statement of payments, signed by the lender) and s.9 (repossession limits and refunds, with its exceptions). The Act covers motor vehicles; most other goods fall outside it (s.1). A refused payment attempt is evidence, not automatic legal tender. A Spore title is a digital record, not a vehicle registration.

### Regulation

- **Non-custodial (not an automatic exemption):** Titlo never holds money. The buyer's node, keys and channels live on the buyer's phone. The CBN's Regulations for Non-Security Virtual Assets (5 Nov 2026) define non-custodial wallets and **list non-custodial wallet services among the services that need a licence or authorisation** (sections 9.1(b) and 9.2), with at least ₦1 billion in capital (section 16.1). So self-custody does not take Titlo outside the rules; a real launch needs a licensed partner and legal advice.
- **Licence fit:** a payment licence alone may not fit. Sources disagree on the capital a PSSP licence needs, so check with the CBN.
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
| Per-audit API fee (paid over Fiber, settled only on success) | Developers, AI agents, other lenders |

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

We found no Lightning- or Fiber-based system that turns instalment payments into portable repayment evidence and a releasable digital title; OpenPAYGo already handles offline device activation. In this hackathon (about 90 entries checked), none we found targets asset finance; other entries cover per-minute metering, bills, remittance, savings groups, pay on delivery and agent payments.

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
| CKB | Agreement, anchor, Protected, payment-attempt and return records; title Spore and deposit under the Titlo lock (2-of-2 fallback); test-naira xUDT |
| Buyer app | WhatsApp-link onboarding, JoyID, PRF key encryption, recovery; pay flows, progress bar, Protected badge; grace requests, faulty-product returns, dispute pack, history sharing |
| Simulators | Bike controller; solar device that accepts real OpenPAYGo codes |
| AI | Contract checker, rights pack, returns helper, four-language voice, grace proposals |
| MCP server and API | 16 MCP tools, 3 resources, 3 prompts; REST API with webhooks; OpenAPI 3.1 file, tool reference, quick-start and curl examples |
| Other screens | Public verifier with QR; lender dashboard; investor export and verification API; union or scheme dashboard; POS agent mode (labelled as a simulation) |

### Build priority (after audit; feature freeze)

| Priority | Item |
| --- | --- |
| P0 | Real multi-hop Fiber instalment payment |
| P0 | Secure cumulative repayment credentials, with the unpaid-invoice leak test |
| P0 | Signed receipt ledger and a verifier that runs locally |
| P0 | CKB-backed agreement commitment |
| P0 | AI contract auditor on an unseen agreement |
| P0 | Simple buyer and lender interfaces; one engine for bike and solar |
| P1 | Hold invoices with random hashes: settle, cancel, expiry, "Recovery pending" |
| P1 | Digital title and deposit release on CKB with malicious-output tests |
| P1 | Mobility and solar on the same engine; third-party payer |
| P2 | MCP server, documented REST API, webhooks |
| P2 | JoyID and browser fiber-js onboarding (native nodes as fallback) |

The README publishes an exact table of what is implemented, tested, simulated and on the roadmap.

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

The money shot is the final payment on a phone: the digital title record and deposit land in the buyer's wallet on-chain, and the bike unlocks for good.

- **Deliverables:** a hosted web UI, a demo video, documentation and a repository (private allowed). Mocked parts are labelled.
- **Needed to start:** a WSS hostname for the VPS (a domain, or a free sslip.io name), the VPS operating system, and the go-ahead to build.

### Demo video

1. WhatsApp link, then fingerprint onboarding.
2. Pay in test naira (or testnet CKB); the bike unlocks.
3. Lender-caused downtime day: the held payment is cancelled and the money is confirmed back.
4. Solar kit arrives faulty on day 2; the buyer taps Return and the money comes back.
5. Rebate by keysend.
6. Jump past 60% of the term: Protected, shown by scanning the QR.
7. The lender refuses payment; the attempt is recorded as evidence.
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
- [Hire-Purchase Act, published text](https://lawcarenigeria.com/hire-purchase-act/)
- [CBN regulations for non-security virtual assets](https://www.cbn.gov.ng/Out/2026/CCD/REGULATIONS%20FOR%20THE%20OPERATIONS%20OF%20NON-SECURITY%20VIRTUAL%20ASSETS%20IN%20NIGERIA.pdf)
- [PayGo at a Crossroads, Acumen](https://acumen.org/wp-content/uploads/2026/04/PayGo-at-a-Crossroads.pdf)
- [Kenyan MPs summon motorcycle loan firms](https://nation.africa/kenya/news/mps-summon-boda-boda-loan-firms-over-theft-repossession-of-bikes-4617574)
- [Tugende and Goldfinch](https://www.monitor.co.ug/uganda/business/markets/us-lender-stares-at-shs18-6b-loss-from-loan-to-tugende--4336030)
- [Moove leaves Nigeria](https://www.icirnigeria.org/moove-leaves-n35bn-worth-of-vehicles-for-drivers-quits-nigeria/)
- [Moove drivers' terms](https://brandspurng.com/2026/12/05/moove-35bn-car-ownership-deal-drivers/)
- [Federal leasing scheme, April 2026](https://www.thisdaylive.com/2026/04/09/fg-partners-firm-association-to-eliminate-exploitative-hire-purchase-for-tricycle-motorcycle-riders)
- [MAX funding and profitability](https://allafrica.com/stories/202601190434.html)
- [Sun King securitisation](https://www.pv-magazine.com/2025/07/29/sun-king-closes-156m-off-grid-solar-deal-in-kenya/)
- [M-KOPA Kenya, 4.8 million customers](https://m-kopa.com/newsroom/m-kopa-kenya-unlocks-kes-207-billion-in-credit-as-4-8-million-customers-report-rising-digital-and-financial-inclusion)
- [Nigeria POS agent network](https://www.mexc.com/news/246780)
