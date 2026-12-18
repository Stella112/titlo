# Titlo webhooks (testnet)

HMAC-signed event notifications. Register an endpoint with the lender key:

```bash
curl -X POST https://titlo.16-61-50-207.sslip.io/api/v1/webhooks -H "authorization: Bearer $LENDER" \
  -H content-type:application/json -d '{"url":"https://example.org/titlo","events":["payment.received","hold.cancelled"]}'
# -> {"id":"…","secret":"whsec_…","events":[…]}   (the secret is shown once; store it)
```

- **URLs:** must be `https`. Plain `http` is allowed only for `127.0.0.1` / `localhost`.
- **Events:** leave out `events` to subscribe to all thirteen.
- **List and remove:** `GET /webhooks` lists subscriptions and recent deliveries. `DELETE /webhooks/{id}` removes one.

## Events

| type | when | data (plus `agreement_id`) |
|---|---|---|
| `payment.received` | an instalment invoice (normal or hold) is Paid | `j`, `units`, `amount`, `payment_hash`, `kind`, `units_paid` |
| `hold.settled` | the lender settled a held day | `day`, `payment_hash`, `amount` |
| `hold.cancelled` | the lender cancelled a held day; the held money is released to the buyer | `day`, `payment_hash`, `amount`, `reason` |
| `hold.expired` | the hold deadline passed and it was cancelled (refund) | same as `hold.cancelled` |
| `return.requested` | the buyer returned the product | `return_id`, `reason`, `refund_amount`, `holds_cancelled`, `status` |
| `attempt.recorded` | the buyer recorded a refused payment attempt (CKB record; evidence, not payment) | `tender_id`, `amount`, `method`, `tx` |
| `protected.reached` | the Protected record was written (threshold paid) | `j`, `threshold`, `protected_tx` |
| `title.released` | the title Spore and deposit were released to the buyer on CKB | `spore_id`, `release_tx`, `buyer_address` |
| `grace.requested` | the buyer asked for grace days | `request_id`, `days`, `reason` |
| `grace.decided` | the lender approved or declined | `request_id`, `status`, `days` |
| `dispute.opened` | the buyer recorded a dispute | `dispute_id`, `tx` |
| `audit.settled` | a paid contract audit was delivered and its payment taken | `payment_hash`, `amount`, `currency`, `document_hash` |
| `audit.cancelled` | a paid audit failed and its held payment was released | same, plus `reason` |

Body: `{"id":"evt_…","type":"…","created_at":"…","network":"testnet","data":{…}}`. Amounts are in shannons.

## Delivery and signature

Each delivery is a `POST` with these headers:

```
Titlo-Event: payment.received
Titlo-Delivery: evt_…
Titlo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
```

- **Retries:** up to 4 attempts (immediately, then after 5 s, 30 s and 120 s), until a 2xx response.
- **Duplicates:** deduplicate on `Titlo-Delivery`.

To verify a delivery:
1. Use the raw body bytes, before any JSON parsing.
2. Recompute the HMAC.
3. Compare in constant time.
4. Reject a `t` more than 5 minutes old.

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyWebhook(secret: string, header: string | undefined, rawBody: string, toleranceS = 300) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > toleranceS) return false;
  const want = createHmac("sha256", secret).update(`${m[1]}.${rawBody}`).digest();
  return timingSafeEqual(want, Buffer.from(m[2], "hex"));
}
```

```python
import hmac, hashlib, re, time
def verify_webhook(secret: str, header: str, raw_body: bytes, tolerance_s=300) -> bool:
    m = re.fullmatch(r"t=(\d+),v1=([0-9a-f]{64})", header or "")
    if not m or abs(time.time() - int(m[1])) > tolerance_s: return False
    want = hmac.new(secret.encode(), m[1].encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, m[2])
```

The Phase 11 gate (`services/mcp/scripts/phase11-gate.ts`) runs this exact check, and rejects both a tampered body and a wrong secret.
