# Titlo: full description, what is built, what is tested

*18 December 2026. Testnet only. Live at https://titlo.xyz. Evidence for every test is in [build-log.md](build-log.md).*

**Pay. Prove. Own.** Titlo turns every instalment payment into proof of ownership.

How to read the labels:

| Label | Meaning |
|---|---|
| **Tested live** | Passed on CKB testnet and Fiber testnet |
| **Tested offline** | Passed an automated test with no network |
| **Built, not fully tested** | The code runs, but an important part has not been proven |
| **Simulated** | Stands in for real hardware or cash, and says so on screen |
| **Not built** | Roadmap |

---

## 1. The problem

People buy motorbikes, cars, solar kits and phones in instalments. The lender keeps the records and controls the lock. A buyer can pay for months and still have nothing independent to show in a dispute. Lenders lose too: collections are costly, disputes are frequent, and investors cannot check repayment data.

## 2. What Titlo does

1. The lender creates an agreement and sends the buyer a link.
2. The buyer reads the terms in plain words and accepts with JoyID (fingerprint, face or screen lock). The agreement is recorded on CKB.
3. The buyer pays 1 day, 3 days or 1 week over Fiber, from a payment node inside the web page.
4. Each payment returns a receipt. Anyone the buyer shows it to can check it against CKB without asking Titlo or the lender.
5. The bike or solar kit unlocks (simulated).
6. A conditional payment can be held. If the lender cancels it, the money is released and the app waits until it is confirmed back.
7. After three-fifths of the price for a motor vehicle, or half for other goods, the buyer is marked **Protected**.
8. When everything is paid, a digital title record and the deposit are released to the buyer on CKB.

**Who it is for:** riders, drivers and households who buy in instalments; the lenders who finance them; investors, unions and schemes who need checkable records; developers and AI assistants.

**One engine.** Bikes, cars, solar kits and phones use the same payments, receipts, records and title. The demo shows two configurations: bike and solar.

---

## 3. What is built, and how it was tested

### Payments

| Feature | What it does | Status |
|---|---|---|
| Instalment payment | Buyer node to hub to lender, over Fiber v0.10.1 | Tested live |
| Payment from the browser | A Fiber node runs inside the payment page | Tested live in a desktop browser. One day also paid by Maris on a phone with JoyID |
| Two currencies | Testnet CKB and tNGN, our own test token | Tested live |
| Public relays | One instalment went through two public Fiber relays in 2.0 s | Tested live (CKB only) |
| Held payment | Money is locked, then taken or given back by the lender | Tested live, both ways |
| Held payment that runs out | Titlo's tracker cancels it at the deadline | Built, not fully tested |
| Cooling-off | Early payments are only held, so a return cancels them | Tested live |
| Rebate or refund after settlement | A new payment sent by the lender | Tested live. Voluntary, never guaranteed |
| Someone else pays | A relative or agent pays; the days go on the buyer's agreement | Tested live |
| Retry after an unpaid invoice | Same days, new code, new payment hash | Tested offline and live |
| Swapped-invoice check | The app compares the invoice with the agreement on CKB and refuses a mismatch | Tested live |
| No double payment | A repeated request runs once | Tested live |
| Channel funded by the buyer's own wallet | Signed in a separate tab | Tested live with a test key, not JoyID |
| Close the channel and take the money out | Then open a new one | Tested live in a desktop browser |

### Receipts and proof

| Feature | What it does | Status |
|---|---|---|
| Receipt chain | Each agreement has a chain of secret values. Its root is on CKB. A receipt hashed back the right number of times must give that root | Tested live |
| Unpaid invoices reveal nothing | The value is masked with a fresh code | Tested offline and live |
| Signed receipt log | The lender signs each entry and links it to the one before | Tested offline; the buyer's browser checks it live |
| Ownership ledger | Days paid minus days refunded | Tested live |
| Verifier | Runs in the visitor's browser against a public CKB node | Tested live: a real receipt passes, a changed one fails |
| Share history | Totals or every receipt, by a link that expires and can be withdrawn | Tested live |
| Weekly progress record | A salted hash, so nothing private is public | Tested live |

**Limit:** the lender creates the receipt chain, so a receipt alone is not proof independent of the lender. It is used together with the signed log and the agreement on CKB.

### On-chain records and title

| Feature | Status |
|---|---|
| Agreement, progress, Protected, refused-payment, return and dispute records on CKB | Tested live |
| Digital title (a Spore) and deposit locked by our own script, `titlo-lock` version 3, written in Rust | Tested: 49 of 49 script checks, and live |
| Release with the lender's signature, paid to the buyer only | Tested live |
| Release by the buyer alone if the lender is silent, after a waiting time (60 blocks, about 10 minutes, on testnet) | Tested live. The app's button with JoyID is not tested |
| Attacks: wrong destination, swapped title, short deposit, early release | Refused in tests |
| Return: buyer and lender both sign to release the deposit | Tested live with a test key |
| Register of approved lenders | Tested live. Titlo's own testnet list with one demo lender, not a licence |

The title record is evidence of completion. It is **not** a registered vehicle title.

### Buyer screens

| Screen | What is there |
|---|---|
| My assets | Left to pay, share paid, next payment, receipts, ownership passport, title and deposit, actions |
| Agreement | Full price, cost of paying in instalments, plain-words summary, lender check, acceptance |
| Pay | Payment node, channel, 1 day / 3 days / 1 week, held payment, grace, return, refused payment, backup |
| Help | Explanations, affordability, letters, rights pack, dispute, history sharing |
| Public page | Status of the asset for anyone who scans its code; names nobody |
| Restore | Brings back an encrypted backup |

Also built: sign-in with JoyID, finding agreements on another device with one signature, and a capped demo for each visitor.

### Lender, investor and partner screens

| Screen | What is there | Status |
|---|---|---|
| Lender workspace | Overview, requests, collections, agreements, disputes, portfolio, payment channels, new agreement, developers | Tested in a desktop browser; actions tested live before the redesign |
| Investor check | Upload an export; each latest receipt is checked against CKB in the browser | Tested live: honest passes, inflated and forged fail |
| Union or scheme | Totals only | Tested live |
| Payment agent | Pays for a cash customer | Tested live. **The cash is simulated** |

Lender money actions have limits per key and go into a log whose entries are chained together.

### AI

AI only explains and drafts. It never moves money or holds keys. Figures are worked out by code, and an answer containing a number that code did not produce is rejected.

| Feature | Status |
|---|---|
| Contract check: finds charges, works out the real total, proposes a correction | Tested live: 23 of 23 checks on 3 sample contracts we wrote. English only |
| Explain my agreement, balance, grace and return messages, credit and risk summaries | Tested live |
| Affordability answer | Passed at 19:48 UTC. **Refused in the last run** (20:16 UTC) because a number did not match, so do not rely on it in a demo |
| Rights pack and letters in English, Pidgin, Yoruba and Hausa | Tested live. **No native speaker has checked the translations** |
| Read aloud | Built, not tested on a phone |

### Simulated devices

| Device | Status |
|---|---|
| Bike controller: accepts only lender-signed passes, never locks while moving, grace period | Simulated |
| Solar kit: OpenPAYGo codes | Simulated device. Codes tested: 18 of 18 official samples |
| Usage meter: one payment buys a batch of units; each unit works once | Simulated meter. Payment and checks tested live |
| Care plan: a service paid in held steps | Tested live |

### For developers

| Feature | Status |
|---|---|
| REST API with an OpenAPI file | Tested live |
| MCP server for AI assistants: 16 tools, 3 resources, 3 prompts | 15 tools tested live, the rights-pack tool against a local server |
| Webhooks: 13 signed event types, with retries | Tested |
| Paid contract audit: HTTP 402, pay over Fiber, taken only if the report arrives | Tested live: one paid and settled, one damaged file cancelled with the money confirmed back |
| TypeScript SDK `@titlo/sdk` | Tested live. In the repository, not on npm |

### Security

| Protection | Status |
|---|---|
| Fiber node controls listen on the server itself only, with a limited token for each user | Tested live: 12 of 12 |
| Payment key encrypted with a passkey or passphrase | Passphrase tested in a desktop browser. **Passkey not tested on a phone** |
| Encrypted backup and restore | Tested live in a desktop browser with a passphrase |
| Getting money back from an old channel after losing a phone | Closing tested. **The final claim is not tested** |
| Watchtower for phones that go offline | Connection and updates tested: 8 of 8. **Punishing an old channel state is not tested.** It shares the hub's server, so protection is not guaranteed |
| Private by default | Receipts need the buyer's key. No names or phone numbers go on CKB |

---

## 4. Measured results (testnet, 18 December 2026)

| What | Result | Runs |
|---|---|---|
| Payment through our hub, all nodes on one server | 0.22 s | median of 10 |
| Cancelled payment confirmed back | 0.22 s | median of 5 |
| Receipt check against CKB | 0.16 s | median of 5 |
| Payment through two public relays | 2.0 s | 1 |
| Browser: tap Pay to day credited | 7.6 s | 1 |
| Browser: opening the payment channel | 2 min 19 s | 1 |
| Paid audit, start to finish | 6.2 s | 1 |

Automated tests: 73 in the core package, 27 in the CKB package, 49 script checks, plus separate tests for features, sign-in, limits, wording, paid audits and solar codes.

## 5. Transactions you can open

| What | CKB testnet transaction |
|---|---|
| Approved lender entry | [0x12198c03…936e](https://testnet.explorer.nervos.org/transaction/0x12198c03b975f0ceed91a796bfb95c1dc59c5408dac691c634e8da6796e5936e) |
| Weekly progress record | [0xa130776a…eb90](https://testnet.explorer.nervos.org/transaction/0xa130776a0d9097cf52abbbc97218e4a160faf0bb14995d28cd2f29d30742eb90) |
| Payment channel opened from a browser | [0xd0254f31…93ba](https://testnet.explorer.nervos.org/transaction/0xd0254f31fd59ad573e83c01c89923b9ba148f74b3dbaa19494ceb834dc1a93ba) |

## 6. Technology

| Part | What is used |
|---|---|
| Payments | Fiber `fnn` and `fiber-js` v0.10.1. Four nodes on the server: hub, lender, test buyer, watchtower |
| Chain | CKB testnet, CCC, Spore, JoyID, a Rust lock script, an xUDT test token |
| Website | Next.js, TypeScript |
| Server | Fastify API, MCP server, shared packages for the rules |

## 7. Not proven yet

- More than one phone. One phone run is done: an agreement accepted with a real JoyID passkey ([recorded on CKB](https://testnet.explorer.nervos.org/transaction/0x65737032b741a00b4c042dc3a174e853bcf4829342ab2903a2948adff237a852)) and one day paid. The server confirms the passkey signature and the payment; the device is as reported by Maris. Other phone models, holds, returns and the title release were not tried on a phone.
- A browser payment on the newest design. The payment code did not change.
- Final recovery of money from an old channel, and the watchtower's punishment step.
- Passkey restore on a second phone, and read aloud.
- Legal text reviewed by a lawyer. It was compared with the published Hire-Purchase Act only.
- Translations checked by native speakers.

## 8. Not built

Real naira, mainnet, physical devices, an independent watchtower, live node event subscription, Igbo, Bluetooth and NFC, seasonal or income-linked repayments, holds spread over several channels, and other sectors such as farming and healthcare.

## 9. Legal limits

- The Hire-Purchase Act covers motor vehicles. Other goods are covered only up to a price of 2,000 naira, so Titlo claims no legal protection for solar kits or phones.
- "Protected" means the lender generally needs a court order, with exceptions. After three unpaid instalments a vehicle may be stored safely until the court decides.
- A refused-payment record is the buyer's own statement, not a payment.
- Letters, statements and certificates are drafts. Titlo gives guidance, not legal advice.
- The buyer holding their own keys does not exempt Titlo from CBN rules. A real launch needs a licensed partner.

## 10. Business model (planned, no revenue yet)

About 1% of collections, a licence per device, verified repayment data for investors, a fee per history check, scheme licences, and a fee per paid audit.
