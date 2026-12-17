# Quickstart: connect an MCP client to Titlo (testnet)

## 1. Connect

**Remote, over streamable HTTP.** Add this to an MCP client config:

```json
{ "mcpServers": { "titlo": { "type": "http", "url": "https://titlo.16-61-50-207.sslip.io/mcp" } } }
```

For buyer tools, add `"headers": { "Authorization": "Bearer <buyer token>" }`.

**Local, over stdio**, from a checkout of this repo after `pnpm install`:

```json
{ "mcpServers": { "titlo": { "command": "pnpm", "args": ["--filter", "@titlo/mcp", "exec", "tsx", "src/stdio.ts"],
  "env": { "TITLO_API_URL": "https://titlo.16-61-50-207.sslip.io/api/v1" } } } }
```

## 2. Three calls

These use the live demo agreement `0x9c9aa693…a0ac` on CKB testnet.

```
I=npx @modelcontextprotocol/inspector --cli https://titlo.16-61-50-207.sslip.io/mcp --transport http
AG=0x9c9aa6937aacf6469b4cc8ada1d45ef35554f5fbe10af3c52d74da900d07a0ac
$I --method tools/list
$I --method tools/call --tool-name titlo_get_status --tool-args-json "{\"agreement_id\":\"$AG\"}"
$I --method tools/call --tool-name titlo_verify_receipt --tool-args-json "{\"agreement_id\":\"$AG\",\"receipt\":\"0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f\",\"j\":2}"
```

Expected output:
- status: `2/4 instalments; paid 3 CKB (testnet) of 5 CKB (testnet); Protected (1/2): yes.`
- verify: `VALID: …`

Change `j` to 3 and you get `NOT VALID: hashing the receipt 3 times does not give the on-chain x0`.

## 3. Without MCP

Every MCP tool is backed by a REST route. See `docs/api.md` and `docs/openapi.yaml`.
