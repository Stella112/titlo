# Titlo MCP server (testnet)

- **Endpoint:** `https://titlo.16-61-50-207.sslip.io/mcp`
- **Transport:** streamable HTTP, stateless (POST only).
- **stdio:** `services/mcp/src/stdio.ts`.
- **SDK:** `@modelcontextprotocol/sdk` 1.32.2.

Titlo runs on CKB testnet and Fiber testnet only. No real money is involved.

## Access levels

| Level | How | Tools |
|---|---|---|
| public | no token | `titlo_verify_receipt`, `titlo_get_agreement`, `titlo_get_status`, `titlo_get_statement` |
| buyer | `Authorization: Bearer <token>` (the per-agreement buyer token from the agreement link `#k=…`, or a buyer API key) | `titlo_request_invoice`, `titlo_request_return`, `titlo_request_grace`, `titlo_share_history` |
| lender | lender API key | Phase 11 (not yet exposed): `titlo_create_agreement`, `titlo_settle_day`, `titlo_cancel_day`, `titlo_send_rebate`, `titlo_list_arrears`, `titlo_export_portfolio` |

How access is enforced:
- The MCP server forwards the caller's bearer token to the REST API, which enforces access. The MCP server holds no keys of its own.
- **Buyer tools never pay.** `titlo_request_invoice` returns a Fiber invoice, which the buyer confirms and pays in the Titlo app.

Errors come back as `isError: true` with the text `{"error":{"code","message","details"}}`. The codes are the same as the REST API's (`not_authorised`, `invalid_input`, `not_found`, `invoice_exists`, `limit_exceeded`, …).

## Tools

All ids and receipts are `0x` followed by 64 hex characters.

| Tool | Access | Input | Returns |
|---|---|---|---|
| `titlo_verify_receipt` | public | `receipt`, `j`, plus `agreement_tx` or `agreement_id`; optional `anchors[{tx,salt}]` and `protected_tx` | Chain-only verification: hashes `receipt` j times and compares the result with x0 from the lender-signed agreement cell on CKB testnet. Also returns units proven, total paid, the Protected threshold, and anchor and protected-record checks. |
| `titlo_get_agreement` | public | `agreement_id` | Terms, x0, on-chain references, status |
| `titlo_get_status` | public | `agreement_id` | Units paid and total, total paid, remaining, Protected, pending holds |
| `titlo_get_statement` | public | `agreement_id` | Statement of account: terms, cost of credit, payments with receipts, refunds, returns, tenders, totals, protection. The statutory s.6 layout is pending the product doc. |
| `titlo_request_invoice` | buyer | `agreement_id`, `units` (1–60) | A Fiber invoice and its amount, plus a link to pay in the app. **Not paid.** |
| `titlo_request_return` | buyer | `agreement_id`, `reason` (`faulty_product`, `cooling_off`, `lender_downtime` or `other`), `refund_units` | Cancels pending holds and, optionally, refunds by keysend. Writes a return record on CKB. |
| `titlo_request_grace` | buyer | `agreement_id`, `days` (1–3), `reason` | A day pass signed with the lender's CKB key. The bike controller verifies it. Maximum 3 grace days per agreement. |
| `titlo_share_history` | buyer | `agreement_id` | A public `/verify` link for each receipt |

Deferred to later phases:
- `titlo_check_contract` and `titlo_build_rights_pack` (AI, Phase 10).
- The lender tools (Phase 11).

## Resources

- `titlo://agreement/{id}`: the agreement.
- `titlo://agreement/{id}/receipts`: all receipts.
- `titlo://agreement/{id}/statement`: the statement.

## Prompts

- "Explain my contract" (`explain-contract`; arguments `agreement_id`, `language`: English, Pidgin, Yoruba or Hausa).
- "Prepare my dispute pack" (`prepare-dispute-pack`).
- "Should I settle or cancel today's hold?" (`settle-or-cancel-hold`; advisory only).

## Example: verify a real receipt

Uses MCP Inspector's CLI:

```
npx @modelcontextprotocol/inspector --cli https://titlo.16-61-50-207.sslip.io/mcp --transport http \
  --method tools/call --tool-name titlo_verify_receipt \
  --tool-args-json '{"agreement_id":"0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac","receipt":"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f","j":2}'
```

Output: `VALID: receipt proves 2/4 instalments; paid 3 CKB (testnet) of 5 CKB (testnet); Protected.`
