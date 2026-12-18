# Titlo: what exists, exactly (testnet build, 2026-12-18)

Maris's security review froze features. This table replaces any broader claim in `docs/product.md` or the pitch.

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
| Instalment payment from the browser node (fiber-js 0.10.1 over WSS) | Implemented, Tested (by Claude in the browser pane, not yet on a phone) | Phase 5 evidence. Phone + JoyID run pending (Maris) |
| tNGN (testnet xUDT) payments, CKB-node buyer | Implemented, Tested | `e2e-tngn.ts`, Phase 9 gate |
| tNGN payments from the browser node | Implemented, not tested | Needs the phone run |
| **Receipts and verification** | | |
| Hash-chain receipt: v2 domain-separated chain; an invoice's payment hash is not a chain link | Implemented, Tested | Core vitest (52), `e2e-live.ts`: the unpaid invoice's hash verifies at no index |
| Conditional (hold) invoices with independent random payment hashes | Implemented, Tested | `e2e-live.ts` (hold cancel, hold settle), `e2e-cooling.ts` |
| Ownership ledger reconciled (credited = settled − refunded units) | Implemented, Tested | `e2e-live.ts`: after a 1-unit refund, credited 3 of 4 paid |
| Signed device-access credentials; the device accepts only these | Implemented, Tested (API side) | `e2e-live.ts` verifies the signature and sequence. Bike simulator UI not re-tested since the change |
| Public verification of a receipt against x0 on CKB | Implemented, Tested | It runs in the verifier's browser (`/verify`). The API `POST /verify` is also available |
| Receipts private (buyer or lender token); public view = terms, progress, on-chain refs | Implemented, Tested | `e2e-live.ts` (401 without a token) |
| History shared only by the buyer (share link) | Implemented | `POST /agreements/{id}/share` (buyer) |
| **Conditional payments and refunds** | | |
| Hold invoice cancel → payer's funds released (no settlement happened) | Implemented, Tested | `e2e-live.ts`: buyer balance restored exactly |
| Cooling-off window: payments held, return cancels all | Implemented, Tested | `e2e-cooling.ts` |
| Refund **after** settlement | Implemented as a lender-initiated keysend; **not guaranteed** | Depends on the lender's node and liquidity. Nothing is collateralised for refunds; only the title deposit is locked |
| Hold expiry → cancel (refund) by the lender tracker | Implemented | Relies on the lender's tracker. Fiber also fails the TLC at its expiry |
| **On-chain records and title** | | |
| Agreement / anchor / protected / tender / return records as signed CKB data cells | Implemented, Tested | Phase 4 tx hashes |
| Title Spore + deposit under titlo-lock v2: release only with x_N, to the buyer, same Spore identity and deposit | Implemented, Tested | ckb-debugger 28/28, including substitution and premature-release attacks. Live release on testnet `0x1f57b0d9…01ee` (v2 code cell `0x949ede12…453a`) |
| Return: deposit back via lender + buyer co-sign (path b) | Implemented, Tested with a test key | JoyID signing of this tx not yet verified |
| Lender reclaim after timeout (path c) | Implemented, debugger-tested only | Not run on chain (30-day timelock) |
| **Statements and legal records** | | |
| Statements of account (s.6 / s.9 / s.9(2) figures) | Implemented, Tested (arithmetic) | Lender-key-signed data summaries, **not** statutory notices. Statute wording not checked (UNVERIFIED) |
| Tender records | Implemented | The buyer's own declaration, written on CKB. It is not signed by the buyer's wallet and not acknowledged by the lender. Evidence of a claim, not proof that a tender was made |
| **Devices and simulators** | | |
| Bike controller | Simulated | Browser page; unlocks only for lender-signed credentials |
| Solar device (OpenPAYGo) | Roadmap (not built) | |
| **Interfaces and AI** | | |
| MCP server (14 of 16 tools listed in the spec) + REST API + OpenAPI | Implemented, Tested | Phase 7 / 11 |
| Webhooks (HMAC) | Implemented, Tested | Phase 11 |
| AI contract check, rights pack (4 languages) | **Not built** | Blocked on `FORTYTWO_API_KEY` |
| Section 84 certificate | **Not built** | A future version could at most produce a draft for a responsible person to sign |
| **Onboarding** | | |
| "Try the demo" button: a capped testnet agreement per visitor | Implemented, Tested (API flow live with a test key; button up to the JoyID step) | `e2e-demo.ts`, `demo-limits-test.ts`, `demo-route-test.ts`. Phone + JoyID run pending |
| JoyID acceptance of the agreement | Implemented | Not yet run on a phone |
| JoyID external channel funding | **Not built** | The demo funds the browser node from the lender wallet (labelled) |
| Browser node key encrypted with WebAuthn PRF / passphrase | Implemented | Not tested on a phone |
| Recovery / restore flow | **Not built** | |
| **Other** | | |
| Investor export | Implemented | `GET /portfolio/export` (lender) |
| Union dashboard, POS agent mode, naira on-ramp | Roadmap (not built) | |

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
  - The thresholds (½, ⅗ for vehicles), the s.6 heads and the s.9(2) computation follow the product specification. They have **not** been checked against the statute text, so they need counsel's confirmation before any reliance.
  - The app does not give legal advice and does not certify evidence.
- **Sectors.** One financing engine serves every asset type: the same chain, invoices, ledger, credentials, records and title. The only per-asset parameters are the threshold and the simulator art.
