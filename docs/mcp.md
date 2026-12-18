# Titlo MCP server (testnet)

- **Endpoint:** `https://titlo.xyz/mcp`
- **Transport:** streamable HTTP, stateless (POST only).
- **stdio:** `services/mcp/src/stdio.ts`.
- **SDK:** `@modelcontextprotocol/sdk` 1.32.2.

Titlo runs on CKB testnet and Fiber testnet only. No real money is involved.

## Access levels

| Level | How | Tools |
|---|---|---|
| public | no token | `titlo_verify_receipt`, `titlo_get_agreement`, `titlo_get_status` |
| buyer | `Authorization: Bearer <token>` (the per-agreement buyer token from the agreement link `#k=…`, or a buyer API key) | `titlo_get_statement` (buyer or lender), `titlo_request_invoice`, `titlo_request_return`, `titlo_request_grace`, `titlo_share_history` |
| lender | a lender key: `lender` (full) or `agent` (tight caps; give this one to an AI assistant) | `titlo_create_agreement`, `titlo_settle_day`, `titlo_cancel_day`, `titlo_send_rebate`, `titlo_list_arrears`, `titlo_export_portfolio` |

How access is enforced:
- The MCP server forwards the caller's bearer token to the REST API, which enforces access. The MCP server holds no keys of its own.
- **Lender money tools are capped and audited.** `titlo_settle_day`, `titlo_cancel_day` and `titlo_send_rebate` are capped per key by the API, and every call is written to an audit log, refusals included (`GET /lender/audit`). A call over a cap returns `limit_exceeded`. The defaults (set by env on the API):

  | key | rebate per call | rebates per day | settle + cancel per day |
  |---|---|---|---|
  | `lender` | 10 CKB | 50 CKB | 200 |
  | `agent` | 1 CKB | 2 CKB | 20 |

  `GET /lender/usage` shows the calling key's caps and what it has used today.
- **Buyer tools never pay.** `titlo_request_invoice` returns a Fiber invoice, which the buyer confirms and pays in the Titlo app.

Errors come back as `isError: true` with the text `{"error":{"code","message","details"}}`. The codes are the same as the REST API's (`not_authorised`, `invalid_input`, `not_found`, `invoice_exists`, `limit_exceeded`, …).

## Tools

All ids and receipts are `0x` followed by 64 hex characters.

| Tool | Access | Input | Returns |
|---|---|---|---|
| `titlo_verify_receipt` | public | `receipt`, `j`, plus `agreement_tx` or `agreement_id`; optional `anchors[{tx,salt}]` and `protected_tx` | Chain-only verification: hashes `receipt` j times and compares the result with x0 from the lender-signed agreement cell on CKB testnet. Also returns units proven, total paid, the Protected threshold, and anchor and protected-record checks. |
| `titlo_get_agreement` | public | `agreement_id` | Terms, x0, on-chain references, status |
| `titlo_get_status` | public | `agreement_id` | Units paid and total, total paid, remaining, Protected, pending holds |
| `titlo_get_statement` | buyer or lender | `agreement_id`, optional `language` (adds a letter) | Hire-Purchase Act statement signed by the lender's CKB key: s.6 (paid / due and unpaid / to become payable, with dates), s.9 status (paid or tendered vs threshold), s.9(2) sum recoverable, and the receipts as evidence. The Act covers motor vehicles; for most other goods these are progress figures, not legal rights. Check the signature with `POST /api/v1/statements/verify`. |
| `titlo_check_contract` | public | `text` (the contract) or `agreement_id`; `paid` and `payment_hash` for the paid audit, which returns an invoice and **never pays it** | AI guidance, not legal advice: clauses with quotes, real total cost, mismatches and proposed corrections. The text goes to Fortytwo. |
| `titlo_request_invoice` | buyer | `agreement_id`, `units` (1–60) | A Fiber invoice and its amount, plus a link to pay in the app. **Not paid.** |
| `titlo_request_return` | buyer | `agreement_id`, `reason` (`faulty_product`, `cooling_off`, `lender_downtime` or `other`), `refund_units` | Cancels pending holds and, optionally, refunds by keysend. Writes a return record on CKB. |
| `titlo_request_grace` | buyer | `agreement_id`, `days` (1–3), `reason` | Sends the request to the lender, who approves or declines it. An approved request gives a signed day pass. Maximum 3 grace days per agreement. |
| `titlo_build_rights_pack` | buyer | `agreement_id`, `language` (`en`, `pcm`, `yo`, `ha`) | Drafts: letter, s.6 request and statement, s.9 status and refund estimate, s.84(4) certificate for a person to check and sign. Section 6 and 9 rights are stated only for motor vehicles. Not legal advice. |
| `titlo_share_history` | buyer | `agreement_id`, `scope` (`summary` or `full`), `expires_days` (1–90) | A link that expires and that the buyer can withdraw |

| `titlo_create_agreement` | lender | `asset_type`, `asset_description`, `n`, `unit_price`, `cash_price`, `hp_price`, `deposit` (deposit + n × unit_price = hp_price), optional `currency`: `CKB` (default; amounts in shannons) or `tNGN` (testnet token; amounts in base units, 100 = 1 tNGN) | `agreement_id`, `x0`, `buyer_link`. The link holds the buyer token, so share it with the buyer only. |
| `titlo_settle_day` | lender (money; capped, audited) | `agreement_id`, `day` | The held payment for link `day` is collected. |
| `titlo_cancel_day` | lender (money; capped, audited) | `agreement_id`, `day`, optional `reason` | The hold is cancelled and the buyer's held payment is released back automatically. |
| `titlo_send_rebate` | lender (money; capped, audited) | `agreement_id`, `amount` (shannons), `reason` | A keysend rebate to the buyer's Fiber node, with its status. |
| `titlo_list_arrears` | lender | `min_days` (default 1) | Agreements behind schedule, grace requests waiting for an answer, and returns. |
| `titlo_export_portfolio` | lender | `format` (`json` or `csv`) | Every agreement with totals, on-chain refs and its latest receipt, which can be checked with `/verify/chain` or at `/investor`. |

## Resources

- `titlo://agreement/{id}`: the agreement.
- `titlo://agreement/{id}/receipts`: all receipts.
- `titlo://agreement/{id}/statement`: the signed statement (needs the buyer's or lender's token).

## Prompts

- "Explain my contract" (`explain-contract`; arguments `agreement_id`, `language`: English, Pidgin, Yoruba or Hausa).
- "Prepare my dispute pack" (`prepare-dispute-pack`).
- "Should I settle or cancel today's hold?" (`settle-or-cancel-hold`; advisory only).

## Example: verify a real receipt

Uses MCP Inspector's CLI:

```
npx @modelcontextprotocol/inspector --cli https://titlo.xyz/mcp --transport http \
  --method tools/call --tool-name titlo_verify_receipt \
  --tool-args-json '{"agreement_id":"0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac","receipt":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'
```

Output: `VALID: receipt proves 2/4 instalments; paid 3 CKB (testnet) of 5 CKB (testnet); Protected.`
