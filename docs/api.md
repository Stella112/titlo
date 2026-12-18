# Titlo REST API (testnet)

- **Base URL:** `https://titlo.xyz/api/v1`
- **Spec:** `docs/openapi.yaml` (OpenAPI 3.1, generated from the API's zod schemas).
- **Amounts:** shannons as decimal strings (1 CKB = 100000000).
- **Testnet only.**

Errors always use the envelope `{ "error": { "code", "message", "details" } }`. Codes include `invalid_input`, `not_found`, `not_authorised`, `invoice_exists`, `hold_expired` and `limit_exceeded`.

Tokens:
- `$BUYER`: the per-agreement buyer token (from the agreement link `#k=…`) or a buyer API key.
- `$LENDER`: the lender key.

```bash
B=https://titlo.xyz/api/v1; AG=0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac
J='-H content-type:application/json'

# public
curl $B/agreements/$AG
curl $B/agreements/$AG/status
curl $B/agreements/$AG/onchain
curl $B/agreements/$AG/acceptance-message
curl $B/hub
curl -X POST $B/verify $J -d '{"agreement_id":"'$AG'","link":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'
curl -X POST $B/verify/chain $J -d '{"agreement_tx":"0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3","link":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'

# buyer (never moves the buyer's money: invoices are paid in the app)
curl -X POST $B/agreements/$AG/invoices -H "authorization: Bearer $BUYER" $J -d '{"units":1}'
curl -X POST $B/agreements/$AG/invoices -H "authorization: Bearer $BUYER" $J -d '{"units":1,"kind":"hold","hold_seconds":86400}'
curl -X POST $B/agreements/$AG/returns  -H "authorization: Bearer $BUYER" $J -d '{"reason":"faulty_product","refund_units":1}'
curl -X POST $B/agreements/$AG/attempts -H "authorization: Bearer $BUYER" $J -d '{"amount":"100000000","method":"cash","note":"agent refused payment"}'
curl -X POST $B/agreements/$AG/grace    -H "authorization: Bearer $BUYER" $J -d '{"days":1,"reason":"sick"}'
curl -X POST $B/agreements/$AG/share    -H "authorization: Bearer $BUYER" $J -d '{"scope":"summary","expires_days":7}'
curl $B/agreements/$AG/receipts -H "authorization: Bearer $BUYER"
curl -X POST $B/agreements/$AG/accept   -H "authorization: Bearer $BUYER" $J -d '{"address":"ckt1…","signature":"…","identity":"…","sign_type":"JoyId"}'
curl -X POST $B/agreements/$AG/node     -H "authorization: Bearer $BUYER" $J -d '{"node_pubkey":"03…"}'
curl -X POST $B/agreements/$AG/node-funding -H "authorization: Bearer $BUYER" $J -d '{"address":"ckt1…"}'

# lender
curl -X POST $B/agreements -H "authorization: Bearer $LENDER" $J -d @agreement.json   # fields: see openapi.yaml createAgreement
curl -X POST $B/agreements/$AG/holds/1/settle -H "authorization: Bearer $LENDER"
curl -X POST $B/agreements/$AG/holds/1/cancel -H "authorization: Bearer $LENDER"
curl -X POST $B/agreements/$AG/anchor -H "authorization: Bearer $LENDER"
```

Lender routes added in Phase 11. The settle, cancel and rebate routes are capped per key and audited, as `docs/mcp.md` describes.

```bash
curl -X POST $B/agreements/$AG/rebates -H "authorization: Bearer $LENDER" $J -d '{"amount":"100000000","reason":"downtime goodwill"}'
curl $B/portfolio/arrears -H "authorization: Bearer $LENDER"
curl "$B/portfolio/export?format=csv" -H "authorization: Bearer $LENDER"
curl $B/lender/usage -H "authorization: Bearer $LENDER"
curl $B/lender/audit -H "authorization: Bearer $LENDER"
curl -X POST $B/webhooks -H "authorization: Bearer $LENDER" $J -d '{"url":"https://example.org/titlo"}'
curl $B/webhooks -H "authorization: Bearer $LENDER"
curl -X DELETE $B/webhooks/<id> -H "authorization: Bearer $LENDER"
```

`POST /agreements/{id}/release` is public. Its body is `{"link": x_N}`, or no link once the agreement is completed. It releases the title and deposit to the buyer, and CKB (titlo-lock) enforces this.

Webhook signature guide: `docs/webhooks.md`.

## Public demo agreements

`POST /demo/agreements` needs no key. The optional body `{ "asset": "solar" }` picks the solar kit (default `bike`). It returns `{ id, buyer_token, lender_token, network }` for a new 7 x 100 tNGN (testnet) agreement.

```bash
curl -X POST https://titlo.xyz/api/v1/demo/agreements
```

Limits (`limit_exceeded`, 422), set by `DEMO_PER_DAY` (20), `DEMO_PER_ADDRESS` (5), `DEMO_WALLET_FLOOR_CKB` (10000) and `DEMO_RESERVE_CKB` (6000). `DEMO_PER_DAY=0` switches it off. A demo not accepted within 24 hours expires. A demo can record 2 tenders.

## Agreements priced in tNGN (testnet)

`POST /agreements` takes an optional `"currency": "tNGN"`. Without it, the agreement is priced in CKB.

- **Amounts:** all amounts (`unit_price`, `cash_price`, `hp_price`, `deposit`, rebates) are tNGN base units, where 100 = 1 tNGN. tNGN is a testnet xUDT with no real value, labelled "tNGN (testnet)".
- **Fiber payments:** invoices, holds, return refunds and rebates carry the tNGN `udt_type_script`, so they move over the tNGN channels via the hub.
- **On CKB:** the agreement record gains `currency` and `udt_type_script`. The title's deposit cell holds the tNGN deposit as an xUDT amount under titlo-lock, and the release moves it to the buyer unchanged.
- **Responses:** `GET /agreements/{id}/status` returns `currency`, `label`, `unit` and `decimals`. `GET /agreements/{id}/onchain` returns `title.deposit_tngn_units`.
- **Caps:** lender caps (`LENDER_CAP_*`) are counted in the agreement's base units.

```bash
curl -s -X POST $API/agreements -H "authorization: Bearer $LENDER" -H 'content-type: application/json' -d '{
  "asset_type":"bike","asset_description":"E-bike (testnet)","n":4,"currency":"tNGN",
  "unit_price":"50000","cash_price":"250000","hp_price":"300000","deposit":"100000"}'
```

## Hire-Purchase Act statement (s.6 / s.9 / s.9(2))

`GET /agreements/{id}/statement` needs the buyer's token (from the agreement link `#k=…`) or a lender key. It returns a statement signed by the lender's CKB key:

- `s6`: (a) amount paid, with receipts; (b) instalments due and unpaid, each with its due date; (c) instalments still to become payable, with first and last due dates. The schedule is one instalment a day from acceptance, and grace days shift it.
- `s9`: paid against the threshold (1/2, or 3/5 for motor vehicles, including motorbikes), and, for motor vehicles, whether a court order is now required to repossess (exceptions: s.9(3) and s.9(5)).
- `act`: whether the Act covers these goods. It covers motor vehicles; other goods only up to ₦2,000 (section 1), and then `s9` and `s9_2` are progress figures, not legal rights.
- `s9_2`: the sum recoverable if the goods are taken without a court order: deposit plus instalments received, less refunds already made.
- `evidence`: receipts, refunds, returns, tenders and anchors.

Anyone can check the signature. The signer must be the lender recorded for the agreement:

```bash
curl -s $B/agreements/$AG/statement -H "authorization: Bearer $BUYER_TOKEN" > statement.json
curl -s -X POST $B/statements/verify -H 'content-type: application/json' --data @statement.json   # {"ok":true,...}
```

`GET /agreements/{id}/status` also returns `tendered`, `paid_or_tendered`, `percent_complete`, `protected_by_receipts` and `title_released`. `protected` counts receipts only; refused payments are shown separately and never count. The on-chain Protected cell follows the same rule, so anyone can re-check it from the chain.

## Contract check (AI, advisory)

`POST /contracts/check` with `{ "text": "…" }` (80 to 20,000 characters). No key. Returns `figures` (each with its quote), `computed`, `findings`, `corrections` and `unverified`. The text goes to Fortytwo and is not stored by Titlo. Limits: 20 checks per network address and 200 in total per UTC day.

## Paid contract audit (HTTP 402, testnet)

One Fiber payment per result. The money is held, and taken only when the report is ready.

```bash
curl -i -X POST $B/audit $J -d '{"text":"…"}'
# 402 { "invoice", "payment_hash", "amount", "currency", "expires_at", "agreement_ref", "document_hash", "network" }
# pay the invoice from your own node, then send the same body again:
curl -X POST $B/audit $J -H "X-Titlo-Payment-Hash: 0x…" -d '{"text":"…"}'
# 200 report + signed receipt, or 422 audit_failed: the held payment was released, nothing was taken
```

- **Body:** `text`, or `file_base64` (a text file). Optional `currency`: `CKB` (1 testnet CKB, the default) or `tNGN`.
- **Bound to the document:** a payment made for one document cannot buy an audit of another.
- **Safe to repeat:** the payment hash is the idempotency key. Repeating never charges twice and returns the same report.
- **Recovery:** the money is back when your own node reports the payment as `Failed`.
- **In code:** `packages/sdk` (`titlo.audit(file)`) checks the invoice, quotes the route fee, and keeps your limits.

## Pay to use (simulated meter)

`POST /agreements/{id}/meter` with `{ session_id, root, units }` returns a hold invoice for a batch of units. The customer makes the spending chain; only its `root` is sent. Once the payment settles, `GET …/meter/{session_id}` returns a batch signed for one meter. The meter counts offline: using unit `k` needs the link the customer releases, and a unit cannot be used twice. The signature proves who signed, not that a physical reading is right.

## Care plans

The lender offers 1 to 6 steps (`POST …/care`). The buyer pays them in order, each on its own hold invoice, at most 2 held at once and each for 1 to 24 hours. The lender takes a step (`…/settle`) or releases it (`…/cancel`); a step nobody decides is released before its deadline. Fiber enforces the cancelling and the expiry, not whether the work was done.

Usage batches, care steps and paid audits never count toward ownership. Their signed receipts are separate from instalment receipts.

## Approved lenders

`packages/ckb/src/register.ts` (`checkLender`) reads Titlo's testnet register straight from CKB: one live cell per lender, signed by a registrar key that the API server does not load. The phone refuses to pay a lender who is not on it. It is Titlo's own list, not a government licence.

## Masked invoices

`POST /agreements/{id}/invoices` returns `nonce` for normal invoices. After paying, the ownership link is `preimage XOR SHA256("TITLO_PAD_V1" || agreement_id || nonce)` (32-byte values). `@titlo/core` exports `unmaskPreimage`.

## Signed receipt log

`GET /agreements/{id}/receipts` also returns `log`, `log_head` and `lender_pubkey`. Check them with `verifyReceiptLog` from `@titlo/ckb`.

## Refused payments

`POST /agreements/{id}/attempts` (older name: `/tender`) records the buyer's statement that a payment was refused. The webhook is `attempt.recorded`.

## Simulated solar device

`GET /agreements/{id}/solar` lists OpenPAYGO codes; `POST /agreements/{id}/solar/code` with `{ "code": "123456789" }` enters one.

## Rights pack, disputes and AI help

```bash
curl -X POST $B/agreements/$AG/rights-pack -H "authorization: Bearer $BUYER" $J -d '{"language":"pcm"}'   # en, pcm, yo, ha
curl -X POST $B/agreements/$AG/disputes    -H "authorization: Bearer $BUYER" $J -d '{"reason":"Charged while the bike was in the workshop"}'
curl -X POST $B/agreements/$AG/assist      -H "authorization: Bearer $BUYER" $J -d '{"topic":"balance","language":"en"}'
curl -X POST $B/agreements/$AG/risk        -H "authorization: Bearer $LENDER" $J -d '{}'
```

- **Rights pack:** drafts with figures filled in by code. Not legal advice.
- **Disputes:** the reply holds `canonical`, the exact text behind the hash on CKB. Keep it: the words are not published.
- **`assist` topics:** `explain_contract`, `balance`, `affordability` (needs `earnings_per_day` and `costs_per_day`), `grace_request`, `return_request`, `credit_summary`. A reply with a number that is not in the facts is rejected (`ai_unavailable`, 503). The facts go to Fortytwo.

## Grace requests

`POST /agreements/{id}/grace` sends a request. The lender answers with `POST /agreements/{id}/grace/{gid}/approve` or `/decline`. An approved pass appears in `GET /agreements/{id}/passes`.

## Sharing

`POST /agreements/{id}/share` returns a link ending in `/shared#t=<token>`. `POST /shared` with `{ "token": "…" }` opens it. `GET /agreements/{id}/shares` lists working links; `DELETE /agreements/{id}/shares/{sid}` withdraws one. Only the buyer can do this.

## Someone else pays

- `GET /invoices/{payment_hash}` shows the state and amount of an invoice. It names nobody.
- `POST /agent/pay` with `{ "payment_hash": "0x…" }` is the **simulated** payment agent: pretend cash, real Fiber testnet payment, demo agreements only.

## Schemes

`GET /schemes/{id}/summary` returns totals only. `demo-riders` is public; others need a lender key or the scheme key. Set `scheme_id` when creating an agreement.

## Repeating a request safely

Send `Idempotency-Key: <8 to 100 letters, digits, - or _>` with a `POST` or `DELETE`. The same key from the same caller returns the first successful reply for 24 hours and runs nothing twice. The same key with a different body is refused.
