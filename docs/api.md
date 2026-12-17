# Titlo REST API (testnet)

- **Base URL:** `https://titlo.16-61-50-207.sslip.io/api/v1`
- **Spec:** `docs/openapi.yaml` (OpenAPI 3.1, generated from the API's zod schemas).
- **Amounts:** shannons as decimal strings (1 CKB = 100000000).
- **Testnet only.**

Errors always use the envelope `{ "error": { "code", "message", "details" } }`. Codes include `invalid_input`, `not_found`, `not_authorised`, `invoice_exists`, `hold_expired` and `limit_exceeded`.

Tokens:
- `$BUYER`: the per-agreement buyer token (from the agreement link `#k=…`) or a buyer API key.
- `$LENDER`: the lender key.

```bash
B=https://titlo.16-61-50-207.sslip.io/api/v1; AG=0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac
J='-H content-type:application/json'

# public
curl $B/agreements/$AG
curl $B/agreements/$AG/status
curl $B/agreements/$AG/statement
curl $B/agreements/$AG/receipts
curl $B/agreements/$AG/onchain
curl $B/agreements/$AG/acceptance-message
curl $B/hub
curl -X POST $B/verify $J -d '{"agreement_id":"'$AG'","link":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'
curl -X POST $B/verify/chain $J -d '{"agreement_tx":"0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3","link":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'

# buyer (never moves the buyer's money: invoices are paid in the app)
curl -X POST $B/agreements/$AG/invoices -H "authorization: Bearer $BUYER" $J -d '{"units":1}'
curl -X POST $B/agreements/$AG/invoices -H "authorization: Bearer $BUYER" $J -d '{"units":1,"kind":"hold","hold_seconds":86400}'
curl -X POST $B/agreements/$AG/returns  -H "authorization: Bearer $BUYER" $J -d '{"reason":"faulty_product","refund_units":1}'
curl -X POST $B/agreements/$AG/tender   -H "authorization: Bearer $BUYER" $J -d '{"amount":"100000000","method":"cash","note":"agent refused payment"}'
curl -X POST $B/agreements/$AG/grace    -H "authorization: Bearer $BUYER" $J -d '{"days":1,"reason":"sick"}'
curl -X POST $B/agreements/$AG/share    -H "authorization: Bearer $BUYER"
curl -X POST $B/agreements/$AG/accept   -H "authorization: Bearer $BUYER" $J -d '{"address":"ckt1…","signature":"…","identity":"…","sign_type":"JoyId"}'
curl -X POST $B/agreements/$AG/node     -H "authorization: Bearer $BUYER" $J -d '{"node_pubkey":"03…"}'
curl -X POST $B/agreements/$AG/node-funding -H "authorization: Bearer $BUYER" $J -d '{"address":"ckt1…"}'

# lender
curl -X POST $B/agreements -H "authorization: Bearer $LENDER" $J -d @agreement.json   # fields: see openapi.yaml createAgreement
curl -X POST $B/agreements/$AG/holds/1/settle -H "authorization: Bearer $LENDER"
curl -X POST $B/agreements/$AG/holds/1/cancel -H "authorization: Bearer $LENDER"
curl -X POST $B/agreements/$AG/anchor -H "authorization: Bearer $LENDER"
```

Not yet built:
- Webhooks (HMAC-signed), and the routes `/rebates`, `/portfolio/export` and `/schemes/{id}/summary`: Phases 11–12.
