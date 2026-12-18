# Titlo: what exists, exactly (testnet build, 2026-12-18)

This table replaces any broader claim in `docs/product.md` or the pitch.

Status labels:
- **Implemented**: the code exists and runs.
- **Tested**: an automated test or a live testnet run passed, with evidence in `docs/build-log.md`.
- **Simulated**: a stand-in for real hardware or a real-world service; it carries a "Simulated" badge in the UI.
- **Roadmap**: not built.

Everything runs on CKB testnet and Fiber testnet (`Fibt`). Testnet CKB and tNGN (testnet) have no value.

## Payments and proof

| Function | Status | Evidence / limits |
|---|---|---|
| **Payments** | | |
| Instalment payment over Fiber, node to node (test buyer node → hub → lender) | Implemented, Tested | `e2e-live.ts`; Phase 3 and the security review run |
| Instalment payment from the browser node (fiber-js 0.10.1 over WSS) | Implemented, Tested live in a desktop browser and, as reported by Maris, on a phone | Phone: one day in tNGN, 18 December, 21:31 UTC |
| tNGN (testnet xUDT) payments, CKB-node buyer | Implemented, Tested | `e2e-tngn.ts`, Phase 9 gate |
| tNGN payments from the browser node | Implemented, Tested live in a desktop browser | 18 December: payments of 3 days and 1 day, each receipt checked on the device. One day paid from a phone, as reported by Maris; the lender's node shows it **Paid** |
| **Sign-in** | | |
| Sign in with JoyID from any page, and "My assets" | Implemented, Tested with a stand-in key | Full flow run in a browser with a local key in place of the passkey. The JoyID window itself needs a person: not yet tested here |
| Find your agreements on another device with one signature | Implemented, Tested | `signin-test.ts` 6/6: one-time code, matched to the key that signed the acceptance, never to a named address. Does not move the payment node |
| **Receipts and verification** | | |
| Hash-chain receipt: v2 domain-separated chain, with masked invoices (C1, C14) | Implemented, Tested | Core vitest (73), `invoice-log-test.ts`, `e2e-live.ts`. An unpaid invoice reveals nothing and burns nothing: the same days can be invoiced again. Tag is `TITLO/chain/v2` with the agreement id in the seed step, not `TITLO_V1` in every step (Maris approved keeping it) |
| Conditional (hold) invoices with independent random payment hashes | Implemented, Tested | `e2e-live.ts` (hold cancel, hold settle), `e2e-cooling.ts` |
| Ownership ledger reconciled (credited = settled − refunded units) | Implemented, Tested | `e2e-live.ts`: after a 1-unit refund, credited 3 of 4 paid |
| Signed device-access credentials; the device accepts only these | Implemented, Tested (API side) | `e2e-live.ts` verifies the signature and sequence. Bike simulator UI not re-tested since the change |
| Public verification of a receipt against x0 on CKB | Implemented, Tested | It runs in the verifier's browser (`/verify`). The API `POST /verify` is also available |
| Receipts private (buyer or lender token); public view = terms, progress, on-chain refs | Implemented, Tested | `e2e-live.ts` (401 without a token) |
| History shared only by the buyer: a link that expires, totals or full receipts, can be withdrawn | Implemented, Tested live (`e2e-features.ts`) | `features-test.ts`. The link's token is stored only as a hash |
| Signed receipt log: each entry signed by the lender, linked to the one before, with sequence, amount and allocation (C13) | Implemented, Tested | ckb vitest (27), `invoice-log-test.ts`. Checked in the buyer's browser. Maintenance and fee buckets exist but nothing uses them yet |
| Protected threshold: 1/2; 3/5 for cars and motorbikes (C9) | Implemented, Tested | `demo-route-test.ts`. Bike agreements created before 11:52 UTC on 18 Dec carry 1/2 on CKB and cannot be changed |
| Protected record keeps the receipt private: a salted hash and the lender-signed number of days (C30) | Implemented, Tested | `e2e-chain.ts`. Records made before this change contain the receipt and cannot be altered |
| Invoice checked before paying: lender's node key from CKB, network, token, amount, days, time left, terms version, one-time code (C22, C28) | Implemented, Tested | core vitest, `pitch-demos.ts`. The payment page has a **Safety test** button that tries a swapped invoice |
| Permanent unlock only with a lender-signed completion authorisation (C31) | Implemented, Tested | `completion.test.ts`, `e2e-title.ts` |
| **Conditional payments and refunds** | | |
| Hold invoice cancel → payer's funds released (no settlement happened) | Implemented, Tested | `e2e-live.ts`: buyer balance restored exactly |
| Cooling-off window: payments held, return cancels all | Implemented, Tested | `e2e-cooling.ts` |
| Refund **after** settlement | Implemented as a lender-initiated keysend; **not guaranteed** | Depends on the lender's node and liquidity. Nothing is collateralised for refunds; only the title deposit is locked |
| Hold expiry → cancel (refund) by the lender tracker | Implemented | Relies on the lender's tracker. Fiber also fails the TLC at its expiry |
| Channel-risk report for the lender: room, held money, time to expiry (C26, C32) | Implemented, Tested | `pitch-demos.ts`, `/lender` |
| **On-chain records and title** | | |
| Agreement / anchor / protected / refused-payment / return records as signed CKB data cells | Implemented, Tested | Phase 4 tx hashes |
| Title record + deposit under titlo-lock v3 (C29): the lender signs the release, or the buyer releases alone after a waiting time | Implemented, Tested | ckb-debugger 49/49 and both paths on testnet (`0x678300cc…e9d6`, `0x922200c4…4938`), attacks refused by CKB. Agreements made before 18 Dec, 14:30 UTC keep lock v2. The waiting time is 60 blocks (about 10 minutes) on testnet |
| The buyer's own button for that release | Implemented, not fully tested | The lock and transactions are tested; the button with JoyID is not. A lender can object only with a signed public record of unpaid days; the script cannot judge whether it is true |
| Return: deposit back via lender + buyer co-sign (path b) | Implemented, Tested live with a test key, now signed in the separate tab | JoyID signing of this tx not yet verified |
| Lender taking a title back alone | Removed for new agreements (C29) | Older agreements still carry a 30-day reclaim path, never used |
| **Statements and legal records** | | |
| Statements of account (s.6 / s.9 / s.9(2) figures) | Implemented, Tested (arithmetic) | Lender-key-signed data summaries, **not** statutory notices. Sections 1, 2, 3, 6 and 9 were compared with the published Act on 18 December, not by a lawyer. Motor vehicles only: other goods above ₦2,000 are outside the Act, and the app says so |
| Refused-payment records (`/attempts`) | Implemented, Tested | The buyer's own declaration, written on CKB. Evidence of an attempt, not payment: it does not count toward Protected |
| **Devices and simulators** | | |
| Bike controller | Simulated | Browser page; unlocks only for lender-signed credentials |
| Solar device (OpenPAYGO Token codes, npm `openpaygo` 0.0.8) | Simulated; codes Tested | `paygo-test.ts`: 18/18 official sample vectors. Same engine as the bike |
| **Interfaces and AI** | | |
| MCP server (all 16 tools) + REST API + OpenAPI | Implemented, Tested | 15 tools live (Phase 7 / 11). `titlo_build_rights_pack` and the new inputs: `services/mcp/scripts/tools-test.ts` against a local server |
| Webhooks (HMAC) | Implemented, Tested | Phase 11 |
| AI contract auditor (`/check`) | Implemented, Tested | `contract-audit-live.ts`: 23/23 checks on 3 sample contracts we wrote (wrong totals; fair; hidden instruction to the AI). English only. The AI quotes; code checks quotes and does the sums. Legal points are not confirmed by counsel |
| Rights pack: letter in English, Pidgin, Yoruba or Hausa; s.6 request and draft statement; s.9 status | Implemented, Tested live (`e2e-features.ts`) | Figures come from code, not AI. The three translations have not been checked by a native speaker. Drafts, not legal advice |
| Read aloud | Implemented, not tested on a phone | Uses the phone's own voices. Says so when there is no Yoruba or Hausa voice |
| AI explanations, affordability, grace and return messages, credit and risk summaries | Implemented, Tested live (`e2e-features.ts`) with the real AI. The affordability answer was refused by the number check in the last run (20:16 UTC) | Code works out the figures; a reply with any number not in the facts is rejected (`features-test.ts`) |
| Dispute record | Implemented, Tested live (`e2e-features.ts`) | A salted hash goes on CKB; the words stay private |
| Lender screen (`/lender`) | Implemented, Tested offline and in a local browser | Collect, give back, rebate, new agreement, approve or decline grace, AI record summary, JSON and CSV export |
| Each demo visitor's own lender view | Implemented, Tested live (`e2e-features.ts`) | Its key works for that one agreement only, with 100 tNGN (testnet) of rebates a day (`features-test.ts`) |
| Section 84(4) certificate | Draft only | For a responsible person to check, complete and sign. Titlo certifies nothing |
| **Onboarding** | | |
| "Try the demo" button: a capped testnet agreement per visitor | Implemented, Tested (API flow live with a test key; button up to the JoyID step) | `e2e-demo.ts`, `demo-limits-test.ts`, `demo-route-test.ts`. Full run with JoyID by Maris on 18 December: accepted, set up, one day paid |
| JoyID acceptance of the agreement | Implemented, Tested live by Maris with a real passkey | 18 December, 19:54 UTC, agreement `0x7b1f899c…`, recorded on CKB (`0x65737032…a852`). One day paid on it at 21:31 UTC |
| Channel funded from the buyer's own JoyID wallet | Implemented, Tested live with a test key in place of the passkey | Fiber's external funding, signed in a separate tab (`/sign`) because JoyID needs a popup. JoyID itself not yet run on a phone. The other button still funds from the lender wallet |
| Browser node key encrypted with WebAuthn PRF / passphrase | Implemented | Not tested on a phone |
| Encrypted backup and restore (payment key, receipts, agreements, key to the open channel's money) | Implemented, Tested live in a desktop browser with a passphrase | `backup-test.ts`, and a wipe and restore on 18 December. Passkey restore on a second phone not tested |
| Getting back money inside an old payment channel after restoring | Implemented. Close request tested live; **final claim not yet tested** | The hub closes with its latest state, then CKB makes everyone wait about 4 hours. Needs a backup made while the channel was open, and the hub's help. The hub takes the spare CKB of a tNGN channel; the buyer gets the tokens and the rest |
| Taking the money out of a channel and opening a new one | Implemented, Tested live in a desktop browser | 2,399.90 tNGN (testnet) came out and paid again from the new channel |
| **Other** | | |
| Investor export and checking page (`/investor`) | Implemented, Tested live in a desktop browser: an honest row passes, an inflated and a forged one fail | Each latest receipt is checked against CKB in the investor's browser |
| Asset page (`/p/<id>`), opened by the code on the bike or kit | Implemented, Tested live in a desktop browser | Paid, refunded and refused totals; checks the Protected record on CKB in the browser |
| Someone else pays (`/pay`) | Implemented, Tested live (`e2e-features.ts`) | The days go on the buyer's agreement |
| Repeated requests never run twice (`Idempotency-Key`) | Implemented, Tested live | `features-test.ts`: the same rebate sent 3 times at once pays once |
| Weekly progress anchors; daily anchor of the lender audit log | Implemented, Tested | `weekly-live.ts`: the job wrote a real record once the last one was dated 8 days back, and nothing at 6 days (`0xa130776a…eb90`). Audit anchor tested offline |
| Instalment through Fiber's public relays instead of our hub | Implemented, Tested live | `relay-live.ts`: buyer, relay 1, relay 2, lender in 2.0 s (`0xd5f6cc18…bcf0`), receipt valid. Testnet CKB only; the test channels were closed afterwards |
| Bike never locks while moving (C15) | Simulated | Simulator has a ride/stop control |
| Union and scheme totals (`/union`) | Implemented, Tested live (`e2e-features.ts`) | Totals only. The demo scheme is public; others need a key |
| Payment agent (`/agent`) | Simulated; implemented, tested live (`e2e-features.ts`) | The cash is pretend; the payment uses Titlo's test node, for demo agreements only |
| Paid contract audit over Fiber, HTTP 402 (C40), and the SDK `titlo.audit(file)` | Implemented, Tested on testnet (staging copy) | `side-test.ts`, `e2e-side.ts`: one audit paid and settled; one damaged file cancelled, money confirmed back by the payer's node |
| Pay to use: a batch of units per payment, customer-made spending chain (C34, C38) | Implemented, Tested on testnet (staging copy), screens in a desktop browser; **the meter is simulated** | `e2e-side.ts`. A signature proves who signed a reading, not that it is physically right |
| Care plan: several held steps, each taken or given back (C35) | Implemented, Tested on testnet (staging copy), screens in a desktop browser | `e2e-side.ts`. At most 2 held at once. Fiber does not prove that the work was done |
| Register of approved lenders on CKB, checked in the buyer's browser | Implemented, Tested on testnet, screens in a desktop browser | Entry `0x12198c03…936e`. Titlo's own testnet list with one demo lender; not a licence |
| Access tokens on the Fiber RPC (C21) | Implemented, Tested live on all four nodes | `check-tokens.mjs` 12/12: each token works only on its own node and only for its own rights. The nodes also listen on 127.0.0.1 only |
| Separate watchtower for phone nodes (C19, C25) | Implemented, not fully tested | Its own node and gate run on the server; `check-watch.mjs` 8/8, and a browser node sent it its channel and every update. Punishing an old channel state while a phone is off was not tested. It shares the hub's server. It covers channels opened after the phone connected to it. **Protection for an offline phone is not guaranteed** |
| Live event subscription from the node (C36) | Roadmap (not built) | The server polls |
| Igbo; Bluetooth and NFC; revenue-linked and seasonal repayments; holds spread over several channels; maintenance and fee entries in use | Roadmap (not built) | |
| Naira on-ramp, physical devices, other sectors, mainnet | Roadmap (not built) | |

## Corrected claims (security review)

- **Fiber expiry.**
  - `final_expiry_delta` (the TLC expiry the payee asks for) is at least **160 minutes** (9,600,000 ms) and at most 14 days in fnn v0.10.1, not 16 h. The code has always used the source value (Correction 1).
  - Separate things, not one "deadline":
    - **invoice expiry**: the invoice can no longer be paid;
    - **TLC expiry**: a held payment fails back to the payer if not settled;
    - **cancellation**: the lender cancels a received hold and the payer's funds are released;
    - **confirmed recovery**: the payer's own node reports the payment `Failed` and its channel balance is back. Only this proves the money returned. `e2e-live.ts` checks it.
- **Refunds.**
  - Only *unsettled* holds return automatically, by cancellation or TLC expiry.
  - After settlement, any refund is a lender-initiated payment. It needs the lender's node to be online and liquid, and nothing guarantees it.
- **Title.** A Spore is a digital record and evidence of the agreement's completion. It is **not** a legally registered vehicle title, and it does not replace registration with any authority.
- **Hire-Purchase Act figures.**
  - The thresholds (½, ⅗ for vehicles), the s.6 heads and the s.9(2) computation were compared with the published Act on 18 December 2026. A lawyer has **not** confirmed them, so get counsel's advice before relying on them.
  - The Act covers motor vehicles. Other goods are covered only up to ₦2,000 (s.1), so Titlo claims no statutory protection for solar kits or phones.
  - The app does not give legal advice and does not certify evidence.
- **Sectors.** One financing engine serves every asset type: the same chain, invoices, ledger, credentials, records and title. The only per-asset parameters are the threshold and the simulator art.
