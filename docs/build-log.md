# Titlo build log

Evidence log for every phase gate. Times are UTC. Testnet only.

---

## Phase 0: Repo bootstrap and fact verification (MUST)

**Started:** 2026-12-17 ~15:17 UTC, on the builder's Windows workstation (`C:\FIBER`), not the VPS.

### Plan
- **Files:** `build spec`, `.gitignore`, `.env.example` (names only), `pnpm-workspace.yaml`, `package.json`, `README.md` stub, §5 directory skeleton, `docs/build-log.md`.
- **Commands:** `git clone --depth 1 --branch v0.10.1 https://github.com/nervosnetwork/fiber.git vendor-src/fiber` (git-ignored, read-only reference); grep the RPC README and source; `npm view` / `gh release view` / `pip index` for package and binary versions.
- **Gate:** this file lists every RPC method and field we plan to use, each with a README line ref at v0.10.1, plus Corrections.

### Source pinned
```
$ git -C vendor-src/fiber describe --tags && git -C vendor-src/fiber rev-parse HEAD
v0.10.1
d9b6bbd74faf5b168244e3ddea5b6762a04e0a71
$ wc -l crates/fiber-lib/src/rpc/README.md
1879
```

### RPC methods and fields used (README = `crates/fiber-lib/src/rpc/README.md` @ v0.10.1)

| Method | README line | Fields we use (exact spelling) |
|---|---|---|
| `node_info` | 640 | returns `pubkey`, `addresses`, `chain_hash`, `udt_cfg_infos`, `default_funding_lock_script` |
| `connect_peer` | 1018 | `address` (multiaddr) or `pubkey`, `save`, `addr_type` |
| `list_peers` | 1059 | returns `peers` |
| `open_channel` | 224 | `pubkey`, `funding_amount` (u128), `public`, `funding_udt_type_script`, `shutdown_script`, `max_tlc_number_in_flight` (L259, default 125); returns `temporary_channel_id` |
| `accept_channel` | 271 | `temporary_channel_id`, `funding_amount`, `shutdown_script`; returns `channel_id` |
| `list_channels` | 324 | `pubkey`, `include_closed`, `only_pending`; returns `channels` (Type `Channel` L1292: `channel_id`, `state`, `local_balance`, `funding_udt_type_script`, …) |
| `shutdown_channel` | 347 | `channel_id`, `close_script`, `fee_rate`, `force` |
| `open_channel_with_external_funding` | 391 | `pubkey`, `funding_amount`, `public`, `funding_udt_type_script`, `shutdown_script` (L410, type `Script`, REQUIRED), `funding_lock_script` (L411, REQUIRED), `funding_lock_script_cell_deps`; returns `channel_id`, `unsigned_funding_tx` (L437) |
| `submit_signed_funding_tx` | 444 | `channel_id`, `signed_funding_tx`; returns `channel_id`, `funding_tx_hash` |
| `new_invoice` | 678 | `amount` (u128), `description`, `currency`, `payment_preimage`, `payment_hash` (L689, hash only = hold), `expiry` (s), `final_expiry_delta` (L693, ms), `udt_type_script`, `hash_algorithm` (L696), `allow_mpp`, `allow_trampoline_routing`; returns `invoice_address`, `invoice` |
| `parse_invoice` | 710 | `invoice`; returns `invoice` |
| `get_invoice` | 727 | `payment_hash`; returns `invoice_address`, `invoice`, `status` |
| `cancel_invoice` | 746 | `payment_hash`; returns `invoice_address`, `invoice`, `status` |
| `settle_invoice` | 765 | `payment_hash`, `payment_preimage`; returns none |
| `send_payment` | 788 | `target_pubkey`, `amount`, `payment_hash`, `invoice`, `timeout` (s), `max_fee_amount`, `keysend` (L816), `udt_type_script`, `custom_records` (L824), `hop_hints`, `dry_run`, `allow_self_payment`, `trampoline_hops`; returns `payment_hash`, `payment_preimage` (L852), `status`, `fee`, `failed_error` |
| `get_payment` | 871 | `payment_hash`; returns `payment_preimage` (L882), `status`, `fee`, `custom_records`, `failed_error` |
| `list_payments` | 993 | `status`, `limit`, `after` |

Enums and types:

| Type | README line | Values |
|---|---|---|
| `Currency` | 1439 | `Fibb` (mainnet, **forbidden**), `Fibt` (testnet), `Fibd` (devnet) |
| `HashAlgorithm` | 1489 | `ckb_hash` (default), `sha256` |
| `CkbInvoiceStatus` | 1424 | `Open`, `Cancelled`, `Expired`, `Received`, `Paid` |
| `PaymentStatus` | 1632 | `Created → Inflight → Success \| Failed` |
| `PaymentCustomRecords` | 1611 | keys are hex `u32` in range 0–65535, values are `0x` hex bytes; values total ≤ 2048 bytes (L954; `MAX_CUSTOM_RECORDS_SIZE` in `fiber/network.rs` L172) |

### §4 facts verified against source

| Fact (build spec §4) | Result | Evidence |
|---|---|---|
| Testnet config: p2p `/ip4/0.0.0.0/tcp/8228`, rpc `127.0.0.1:8227`, CKB rpc `https://testnet.ckbapp.dev/`, 2 bootnodes | ✅ | `config/testnet/config.yml` L4, L16–18, L90, L93 |
| UDT whitelist key | ✅ key is `ckb.udt_whitelist` (entries: `name`, `script`, `cell_deps`, `auto_accept_amount`) | `config/testnet/config.yml` L94 |
| Run with `FIBER_SECRET_KEY_PASSWORD`, key at `<dir>/ckb/key` | ✅ | `docs/notes/backup-guide.md` L15, L54 |
| WSS via nginx stream + ssl_preread, 443 → 8443 (TLS) → node 8228 | ✅ | `docs/fiber-node-wss.md` L27–35, L83–143 |
| External funding: `shutdown_script` REQUIRED; fiber-wallet CCC signer incl. JoyID redirect | ✅ | README L410; `docs/external-funding.md` L20–31 (pinned commit `77decbbe`) |
| `new_invoice` field list | ✅ | README L678–707 |
| `hash_algorithm` default `ckb_hash` | ✅ | README L1489; `settle_invoice` uses `invoice.hash_algorithm().unwrap_or_default()` in `fiber/network.rs` |
| Duplicate hash → "invoice already exists", even after cancel | ✅ check is `store.get_invoice(hash).is_some()`; cancel only flips the status and never deletes the invoice | `rpc/invoice.rs` (in `new_invoice`, `return error("invoice already exists")`); `fiber/network.rs` `cancel_invoice` |
| Normal invoice cannot be cancelled once its preimage exists | ✅ `Received` + stored preimage → `PaymentPreimageAlreadyExists`; `Paid` → `InvoiceAlreadyPaid` | `fiber/network.rs` `cancel_invoice` (~L4919) |
| `settle_invoice` checks preimage against hash | ✅ `HashMismatch`; only allowed in status `Received` | `fiber/network.rs` `settle_invoice` |
| Hold auto-cancel at min(invoice expiry, TLC expiry) | ✅ `hold_expire_at = min(timestamp + expiry, tlc.expiry)` (or `tlc.expiry` if no expiry); `HoldTlcTimeout` | `fiber/channel.rs` L1739–1759; `fiber/network.rs` L976, L4417 |
| Max 125 TLCs in flight | ✅ `MAX_TLC_NUMBER_IN_FLIGHT = 125` | `fiber/channel.rs` L353; README L259 |
| `PEER_CHANNEL_RESPONSE_TIMEOUT = 30 s` (release builds) | ✅ comment: "not acked in 30 seconds, we will try to disconnect the peer" | `fiber/channel.rs` L154–159 |
| `final_expiry_delta` max 14 days | ✅ `MAX_PAYMENT_TLC_EXPIRY_LIMIT = 14 d` | `fiber/config.rs` L58; `rpc/invoice.rs` L249 |
| `send_payment` field list | ✅ (also `target_pubkey`, `amount`, `max_fee_rate`, `max_parts`, `final_tlc_expiry_delta`, `tlc_expiry_limit`) | README L788–866 |
| v0.10.1 release binary | ✅ `fnn_v0.10.1-x86_64-linux-portable.tar.gz`, `-x86_64-linux.tar.gz`, `-aarch64-linux-portable.tar.gz`, `-x86_64-windows.tar.gz`, darwin | `gh release view v0.10.1 -R nervosnetwork/fiber` |
| npm `@nervosnetwork/fiber-js@0.10.1` | ✅ exists; 0.11.0-rc1/rc2 also published (not used) | `npm view` |
| CCC packages exist | ✅ `@ckb-ccc/core` 1.25.0, `@ckb-ccc/ccc` 1.3.9, `@ckb-ccc/spore` 1.6.18, `@ckb-ccc/joy-id` 1.2.9, `@ckb-ccc/connector-react` 2.3.2 (latest at 2026-12-17) | `npm view` |
| `@modelcontextprotocol/sdk` | ✅ 1.32.2 | `npm view` |
| `openpaygo` (PyPI) | ✅ 0.8.1 | `pip index versions openpaygo` |

### Corrections (source wins)

1. **`final_expiry_delta` minimum is 160 minutes, not 16 hours.** `MIN_TLC_EXPIRY_DELTA = DEFAULT_COMMITMENT_DELAY_EPOCHS(1) × MILLI_SECONDS_PER_EPOCH(4 h) × 2/3` = 9 600 000 ms (`fiber/config.rs` L39, L45, L54). When the field is omitted it defaults to this minimum (`rpc/invoice.rs` L242). **Effect:** multi-day holds (3 days, 1 week) must set `final_expiry_delta` explicitly (≤ 14 d) and a matching `expiry`, otherwise the hold auto-cancels at the TLC expiry.
2. **`cancel_invoice` works on `Received` hold invoices.** The README text says "only when invoice is in status `Open` can be canceled" (L748), but the code rejects only `Paid`, `Cancelled`, and `Received`-with-stored-preimage. A held TLC with no preimage can be cancelled, which is what the refund flow needs. Phase 1 gate (b) will confirm this on testnet.
3. **Installer default version is 0.9.0** (`FNN_VERSION_DEFAULT="0.9.0"`, install.sh L12). We must pass `FNN_VERSION=0.10.1`. The network is chosen by an internal `network` value validated as `testnet|mainnet` (L125), not obviously by a `NETWORK` env var. **Decision:** download the v0.10.1 release tarball directly and use `config/testnet/config.yml` from the tag, so there is no risk of a mainnet prompt.
4. **`custom_records` limit:** the total size of the values is capped at 2048 bytes (README L954, enforced by `MAX_CUSTOM_RECORDS_SIZE`, `fiber/network.rs` L172). Keysend receipts and refund records must fit within this.

### UNVERIFIED (to check in the phase that uses it)
- **fiber-js bundle size.** The npm tarball for `@nervosnetwork/fiber-js@0.10.1` unpacks to 33,666,584 bytes, which does not match the "≈16.6 MB raw" in §4.1. The tarball may ship more than one build. Measure the actual WASM file in Phase 5.
- **Hold with a chain hash after a cancel (§6.1).** From reading the source, this should work: link k's hold uses `payment_hash = SHA256(x_k) = x_{k-1}`, and the follow-up invoice reveals `x_{k+1}` with hash `x_k`. That is a different, never-stored hash, so "invoice already exists" should not fire. This is the Phase 1 gate (e) test.
- **CCC API names** (`createSpore`, `transferSpore`, the JoyID signer class) have not been read in `node_modules` yet. They will be checked in Phase 4 before use.
- **`ckb-script-templates` + `sha2` no_std on riscv64imac.** To be checked in Phase 8.
- **docs.ckbccc.com URL.** Not checked yet.

### Open inputs (§2): blocking Phase 1
- VPS OS/version, public IP, domain (or sslip.io), GitHub repo name, link to the Titlo product doc.
- This session runs on a Windows workstation with no SSH target configured. Phase 1 needs either SSH access to the VPS or instructions to run commands there.

### Gate result
Every RPC method and field in the plan has a README line ref above. Corrections and UNVERIFIED items are recorded. **Phase 0 gate: PASS.**

---

## Phase 1: Fiber nodes and smoke test (MUST)

**Host:** beam VPS `ubuntu@16.61.50.207` (AWS Lightsail, Ubuntu 24.04.4 LTS, x86_64, 2 vCPU, 3.7 GB RAM). Chosen by Maris on 2026-12-17.
**Host constraints:** the box is shared with other live services. A Dockerised Caddy (`edge-caddy`) owns 80/443, and ufw is active. Titlo lives only under `/opt/titlo` and must not touch other services.

### Plan
- **Binary:** `fnn_v0.10.1-x86_64-linux-portable.tar.gz`, with its sha256 checked against the GitHub release asset digest `a60206ba…6bd7`. Installed to `/opt/titlo/bin`.
- **Keys:** fnn does not generate a key (`ckb/config.rs` `read_secret_key`). A plaintext hex key (no `0x`) in `<dir>/ckb/key` is encrypted with `FIBER_SECRET_KEY_PASSWORD` on first start. Each node gets a key generated with `openssl rand -hex 32` on the VPS. The password goes in `/opt/titlo/secrets/fnn.env` (mode 600). Keys and the password are never printed.
- **Configs:** each node is based on `config/testnet/config.yml` @ v0.10.1, changing only `fiber.listening_addr`, `rpc.listening_addr` (127.0.0.1) and `announce_listening_addr`.

  | Node | Dir | P2P | RPC |
  |---|---|---|---|
  | hub | /opt/titlo/nodes/hub | 8228 | 127.0.0.1:8227 |
  | lender | /opt/titlo/nodes/lender | 8238 | 127.0.0.1:8237 |
  | buyer-test | /opt/titlo/nodes/buyer | 8248 | 127.0.0.1:8247 |

- **Services:** systemd units `titlo-fnn-{hub,lender,buyer}.service`.
- **Public exposure:** none in Phase 1. The nodes connect to each other over 127.0.0.1. Opening the hub P2P port and WSS is deferred to Phase 5 (see the open question about Caddy vs nginx).
- **Funding:** CKB testnet faucet → each node's `default_funding_lock_script` address.
- **Channels:** buyer-test → hub, hub → lender (CKB).
- **Gate tests (scripted in `infra/smoke/`):** (a) chain invoice with `sha256` paid, and the preimage from `get_payment` hashes to the payment hash; (b) hold → `Received` → `cancel_invoice` → payer `Failed` and balance restored; (c) hold → `settle_invoice` → `Paid`; (d) keysend with `custom_records`, received by the lender; (e) chain-hash hold after a cancel.

### Capacity check (2026-12-17 ~14:30 UTC, at Maris's request, before installing)
- **Baseline:** load average 0.06; RAM 3832 MB total, 1799 MB used, **2032 MB available**; **no swap**; disk 60 GB free; 2 vCPU Xeon 8259CL. No memory pressure (PSI 0.00).
- **Binary:** sha256 matched the release digest. `fnn --version` → `fnn Fiber v0.10.1 (d9b6bbd 2026-11-14)`, which is the same commit as the tag we verified in Phase 0.
- **One-node probe:** a throwaway key in `/tmp`, RPC on 127.0.0.1:18227, connected to the testnet bootnodes for 90 s.
  ```
  t=10s RSS=54 MB CPU=43.3%
  t=30s RSS=56 MB CPU=26.7%
  t=60s RSS=57 MB CPU=17.5%
  t=90s RSS=60 MB CPU=20.6%
  node_info → version 0.10.1; graph_nodes returned 17 nodes; data dir 912K
  ```
  The probe was killed and its directory deleted.
- **Runtime estimate:** 3 × fnn ≈ 180–250 MB, plus API, MCP and Next.js production servers ≈ 300–400 MB, for a total of about 0.6 GB out of the 2.0 GB available. **This fits.**
- **Risk: builds.** `next build` can peak at 1–1.5 GB, and there is no swap, so the OOM killer could hit the other projects on this box. **Mitigation:** run builds on the workstation and ship the output to the VPS, or add a swapfile (a system change, needs Maris's OK). The Rust contract (Phase 8) is built and tested locally with `ckb-debugger`; rustc is not installed on the VPS.

### Setup evidence (2026-12-17, beam VPS)
- **Nodes:** `titlo-fnn@{hub,lender,buyer}` (systemd template `infra/systemd/titlo-fnn@.service`, `MemoryMax=400M`). Configs come from `infra/fnn/gen-config.sh` and `infra/fnn/setup-nodes.sh`. Every RPC and P2P listener is on 127.0.0.1:
  ```
  127.0.0.1:8227 127.0.0.1:8228 127.0.0.1:8237 127.0.0.1:8238 127.0.0.1:8247 127.0.0.1:8248
  hub: active mem=23MB   lender: active mem=23MB   buyer: active mem=23MB
  ```
- **Chain:** `node_info.chain_hash = 0x10639e08…3f9606`, equal to `get_block_hash(0x0)` on `testnet.ckbapp.dev`, so the nodes are on testnet.
- **Node identities:**

  | Node | pubkey | CKB testnet funding address |
  |---|---|---|
  | hub | `02cdd4d4…24c1cb` | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2kxfqw95y4lach8xhru9cqdyw6q6xut0game4af` |
  | lender | `02281b49…ccad2e` | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqdmxklay2qy8d03vdjhjpwvkeerz2tz5hgkjfdch` |
  | buyer-test | `03a61c30…c2da4b` | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqt6px6uwcekk9vqehpvpx3sqn6gvmj4n0qnufs0s` |

  Addresses were derived with `ccc.Address.fromScript(default_funding_lock_script, new ccc.ClientPublicTestnet())` (`@ckb-ccc/core` 1.25.0; signatures read in `dist.commonjs/barrel-*.d.ts`).
- **Faucet:** 10,000 CKB claimed per node at faucet.nervos.org. `infra/smoke/balances.sh` → `titlo-hub: 10000.0 CKB / titlo-lender: 10000.0 CKB / titlo-buyer: 10000.0 CKB`.
- **Channels** (`infra/smoke/channels.mjs`, 1000 CKB opener funding, auto-accepted):
  ```
  15:00:07 hub->lender READY channel_id=0x1141f0f0…c34505 outpoint=0x683749651e8e2989bec076ab4efef9ad1220e7b96c0e38b60cb49bfc4ada920c00000000 local=90000000000
  15:01:37 buyer->hub  READY channel_id=0x84da0e5b…5deecb outpoint=0xbd36456e595d82e72b8a2dcfac6a39e2ae243244b13768d20ba6088fdc6d8ac100000000 local=90000000000
  ```
  Funding txs: https://testnet.explorer.nervos.org/transaction/0x683749651e8e2989bec076ab4efef9ad1220e7b96c0e38b60cb49bfc4ada920c and https://testnet.explorer.nervos.org/transaction/0xbd36456e595d82e72b8a2dcfac6a39e2ae243244b13768d20ba6088fdc6d8ac1
- **First attempt failed:** both channels were opened at once, and the hub's acceptor funding failed with `Failed to build CKB tx: balance capacity error: capacity not enough: need more capacity, value=100.0`. The hub's only cell (from the faucet) was locked in its own pending hub→lender funding tx. **Fix:** `channels.mjs` now opens channels one at a time.

### Gate run: `infra/smoke/gates.mjs` (buyer-test → hub → lender, 1 CKB per payment; preimages are throwaway test values)
```
$ node infra/smoke/gates.mjs
15:08:33 (a) payment_hash=0xd3cdc2185ad5c7a3e753e3e4d80bb4e1da1299b841d66129b4d774474a0b03f5 status=Success fee=100000 payer_preimage=0x58c89d10e266da498ef530c934e966c8162f84663b108bdd5e7a7ece5dda9d84 sha256(preimage)==payment_hash: true invoice=Paid
15:08:35 (b) hold Received; buyer local_balance before=89399400000 during=89399400000 offered_tlc=100100000
15:08:37 (b) payment_hash=0x7941580ad0438327b6331de965fe122eb1054e1c4b59ef24ad58cb310ed5e40a cancel_invoice status=Cancelled payment=Failed (InvoiceCancelled) buyer local_balance after=89399400000 refunded=true
15:08:41 (c) payment_hash=0x0a19354632876ebcbc8be4625d97cf1cc4d8923f75457b276700240ce6ae378c settle_invoice ok; payment=Success payer_preimage==secret: true invoice=Paid
15:08:43 (d) keysend payment_hash=0x0a5b78c67e63aa8d39714778a5a16683aabd7b02b36b7011995156f7250f0c6d status=Success sender custom_records={"0x1":"0x7469746c6f","0x2":"0x726566756e643a676174652d64"} lender local_balance +100000000
15:08:49 (e) x_0=0x6e60cf550527fa32bd60f640d5e06cd352d53ba3f24068d69bc37da6795b14a1 hold(hash=x_0) cancelled; reuse hash x_0 -> rejected: invoice already exists; invoice(preimage=x_2) payment_hash=0x83262d537e9ea3e0151541bd85f6a635a0476f7bdb43727b848b3afb10319002 ==x_1: true payer_preimage=0x234db56922ff5e41a61564cdf7c841655fb2b7d49ad8f477fcd740e412eb3b80 sha256^2(preimage)==x_0: true
15:08:51 (f) hold Received; invoice expiry=30 s; held TLC expiry=2026-12-23T03:08:49.236Z; waiting 30 s expiry + 2 x 60 s CheckChannels sweeps...
15:11:33 (f) payment_hash=0x4cf1021a0dc391b0e2530999386168d484a24c88a12272133af5fc1970a83d22 after 160 s (> invoice expiry): still held=true; backend cancel_invoice -> Cancelled; payment=Failed (InvoiceCancelled)
15:11:33 RESULTS {"a":true,"b":true,"c":true,"d":true,"e":true,"f":true}
exit=0
```
- **(a)** ✅ The sha256 chain-style invoice was paid. The payer's `payment_preimage` from the payment record hashes to `payment_hash`. Routing fee was 0.001 CKB.
- **(b)** ✅ Hold → `Received` → `cancel_invoice` → payer `Failed (InvoiceCancelled)`. The buyer's balance went back exactly to its pre-payment value, so the refund was automatic. This also confirms Correction 2: `cancel_invoice` works on a `Received` hold.
- **(c)** ✅ Hold → `settle_invoice` → payer `Success`, and the payer learned the lender's secret. Invoice status is `Paid`.
- **(d)** ✅ Keysend with `custom_records` succeeded, and the lender's channel balance went up by exactly 1 CKB. See Correction 5 for why the records can't be read on the receiver.
- **(e)** ✅ **The chain-hash hold design works.** A hold on `x_0 = SHA256(x_1)` was cancelled. Reusing `x_0` is rejected with `invoice already exists`. The next invoice reveals `x_2` (its hash is `x_1`, which was never stored) and is paid, and `SHA256²(x_2) == x_0`. **§6.1 stands as written; no switch to random hashes is needed.**
- **(f)** ✅ **Hold-expiry behaviour recorded.** See Correction 6. The deadline is enforced by the backend.

### Corrections found in Phase 1 (source wins)
5. **Received keysend `custom_records` cannot be read through RPC.** The receiver validates them and stores them with `insert_payment_custom_records` (`fiber/channel.rs` L2160–2164), but no RPC method reads them back. `get_payment` shows them only on the sender's side. **Effect:** a buyer receiving a refund keysend can't read its metadata from their node. The refund reason and receipt must come from the Titlo API, keyed by `payment_hash`.
6. **A `Received` hold ignores its invoice `expiry`.** `timeout_hold_tlc` (`fiber/network.rs`) returns early when the invoice status is `Received`: "we ignore the hold TLC timeout and only remove the TLC when it actually expires". So §4.1's "holds auto-cancel at min(invoice expiry, TLC expiry)" applies only to holds that were never fully received. Observed: with a 30 s expiry the hold was still held after 160 s. In an earlier run a held TLC had an expiry 14 days out (2026-12-31). **Effects:**
   - The lender backend must call `cancel_invoice` at each hold's deadline. This is the `hold.expired` webhook path.
   - Payers should cap TLC lifetime (`send_payment.tlc_expiry_limit` / `final_tlc_expiry_delta`, README L788ff) so a lender who disappears can't lock buyer funds for days.
   - `settle_invoice` is still accepted after the invoice expiry, as long as the status is `Received`.
7. **A node can't fund two channels at once from a single cell.** It's locked while its own funding tx is pending (see the setup evidence above). Channel opening and auto-accept on the hub must be sequenced, or the hub must hold several cells.

### Gate result
(a)–(e) pass on live testnet, and (f) records the hold-expiry behaviour. **Phase 1 gate: PASS.**

---

## Phase 2a: `packages/core` hash chain (MUST, part 1 of Phase 2)

Maris asked for the hash chain first (2026-12-17). The s.6 / s.9 / s.9(2) statements (Phase 2b) wait for the product doc or the rule text. **UNVERIFIED:** the legal formulas are not implemented, to avoid guessing.

### Plan
- **Package:** `packages/core` (`@titlo/core`), pure TypeScript, ESM. Tested with vitest.
- **Hashing:** WebCrypto `crypto.subtle.digest("SHA-256")`, available in Node ≥ 20 and in browsers. This avoids a new hashing dependency, and the same code runs in the API, the bike simulator and the verifier.
- **Modules:**
  - `hex.ts`: strict 32-byte hex parsing.
  - `chain.ts`:
    - `x_N = SHA256(seed ‖ agreement_id)` and `x_{i-1} = SHA256(x_i)`.
    - `linkAt`, `buildChain`, `x0`.
    - `verifyLink(x_j, j, x_0, maxSteps)` and `verifyAdvance(new, newJ, known, knownJ, maxSteps)` (for the simulator).
  - `plan.ts`: chain ledger.
    - Invariant: **revealed index `last` == units paid**.
    - Invoice for k units: preimage `x_{last+k}`, payment_hash `x_{last+k-1}`.
    - The hold for the next unit uses payment_hash `x_last`.
    - Every issued hash index is recorded and never reused, because Fiber rejects it with "invoice already exists", even after a cancel (gate (e)).
    - After a cancelled hold, the next invoice must cover ≥ 2 units.
  - `invoice.ts`: builds exact v0.10.1 `new_invoice` params (`amount`, `currency: "Fibt"`, `payment_preimage` | `payment_hash`, `hash_algorithm: "sha256"`, `expiry`, `final_expiry_delta`, `description`, `udt_type_script`). It asserts `SHA256(preimage) == expected payment_hash` before returning. `final_expiry_delta` must be within [9 600 000 ms, 1 209 600 000 ms] (Correction 1).
- **Gate:** `pnpm --filter @titlo/core test` is green, including tamper tests (wrong link, skipped link, reused hash, j > max, j > N, malformed hex). The chain must also reproduce live gate (e) values: `SHA256²(x_2) == x_0`.

### Evidence
```
$ pnpm --filter @titlo/core typecheck   # tsc --noEmit, exit 0
$ pnpm --filter @titlo/core test -- --reporter=verbose
✓ test/plan.test.ts > chain ledger planning > k units reveal x_{last+k} with payment_hash x_{last+k-1}; last == units paid
✓ test/plan.test.ts > chain ledger planning > hold for next unit uses payment_hash x_last
✓ test/plan.test.ts > chain ledger planning > after a cancelled hold, the burnt hash forces >= 2 units (matches live gate (e))
✓ test/plan.test.ts > chain ledger planning > reused hash is refused even if issued twice by mistake
✓ test/plan.test.ts > chain ledger planning > cannot pay past N, pay a stale plan, or pay an unissued invoice
✓ test/plan.test.ts > chain ledger planning > rejects bad unit counts
✓ test/plan.test.ts > new_invoice params (Fiber v0.10.1 field names) > chain invoice: exact fields, Fibt, sha256, hex amounts
✓ test/plan.test.ts > new_invoice params (Fiber v0.10.1 field names) > refuses to build when SHA256(preimage) != expected hash (wrong or skipped link)
✓ test/plan.test.ts > new_invoice params (Fiber v0.10.1 field names) > hold invoice: payment_hash only, never a preimage
✓ test/plan.test.ts > new_invoice params (Fiber v0.10.1 field names) > final_expiry_delta bounds follow source (160 min .. 14 days), not 16 h
✓ test/plan.test.ts > new_invoice params (Fiber v0.10.1 field names) > rejects zero/negative amounts and prices
✓ test/chain.test.ts > sha256 > matches the known vector for 32 zero bytes
✓ test/chain.test.ts > sha256 > reproduces live testnet gate (a): SHA256(payer preimage) == payment_hash
✓ test/chain.test.ts > sha256 > reproduces live testnet gate (e): x_2 -> x_1 (payment_hash) -> x_0
✓ test/chain.test.ts > chain construction > x_N = SHA256(seed ‖ agreement_id)
✓ test/chain.test.ts > chain construction > x_{i-1} = SHA256(x_i) for every link, and buildChain agrees with linkAt
✓ test/chain.test.ts > chain construction > different seed or agreement id gives an unrelated chain
✓ test/chain.test.ts > chain construction > rejects links beyond N and bad N
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > accepts every genuine (x_j, j)
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects a wrong link (random value)
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects a skipped/misindexed link (x_{j+1} claimed as j, x_{j-1} claimed as j)
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects a one-bit flip
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects a valid link against another agreement's x_0
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects j > N when N is given
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > throws limit_exceeded when j > maxSteps
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > rejects malformed input
✓ test/chain.test.ts > verifyLink (receipt vs x_0) incl. tamper cases > accepts uppercase hex (normalised)
✓ test/chain.test.ts > verifyAdvance (simulator incremental check) > accepts forward advances of 1 and many
✓ test/chain.test.ts > verifyAdvance (simulator incremental check) > rejects replay, going backwards, wrong index and beyond N
✓ test/chain.test.ts > verifyAdvance (simulator incremental check) > enforces the 2000-hash default cap
Test Files  2 passed (2)
Tests  30 passed (30)
```
- The tests reuse **real values from the live testnet gate run**: (a) `SHA256(0x58c8…9d84) == 0xd3cd…03f5`, and (e) `x_2 = 0x234d…3b80 → x_1 = 0x8326…9002 → x_0 = 0x6e60…14a1`. The core library agrees with what Fiber did on-chain.
- **Tamper coverage:** wrong link, skipped or misindexed link (both directions), a one-bit flip, a link checked against another agreement's `x_0`, j > N, j > maxSteps (`limit_exceeded`), malformed hex and indices, reused hash (`invoice_exists`), stale plan, paying an invoice that was never issued, and paying past N (`chain_exhausted`).
- **Design note (pricing after a cancelled hold):** with the invariant `last == units paid`, a cancelled hold burns the hash `x_last`. The next invoice must cover ≥ 2 units (`minUnits`). This matches §6.1 ("the next invoice reveals one extra link, priced for all links revealed"), and the refunded day is never charged.

### Gate result
vitest is green, 30/30, including the tamper tests. **Phase 2a: PASS.** Phase 2b (s.6 / s.9 / s.9(2) statements) is open, waiting on the product doc or the rule text.

---

## Phase 3: `services/api` invoices, holds, refunds, returns, tender (MUST)

Started 2026-12-17 ~16:25 UTC with Maris's go-ahead. Statements (Phase 2b) are deferred until the product doc arrives.

### Plan
- **`packages/fiber`:** a typed JSON-RPC client. It only uses methods and fields from the Phase 0 table (`node_info`, `new_invoice`, `get_invoice`, `cancel_invoice`, `settle_invoice`, `send_payment`, `get_payment`, `list_channels`).
- **`services/api`:** Fastify plus zod, run with `tsx`. It runs on the VPS, next to the nodes, using the lender RPC at 127.0.0.1:8237.
  - **Store:** a JSON file written atomically (tmp + rename). Each agreement's seed is encrypted with AES-256-GCM using `LENDER_STORE_KEY` and is never returned or logged (§1.5).
  - **Agreement:** a random 32-byte `agreement_id`, N, unit price, cash/HP price, deposit, asset type, threshold (½, or ⅗ for vehicles, per §3), and the buyer's Fiber pubkey (for refunds). `x_0` is computed with `@titlo/core`.
  - **Invoices:** the chain ledger from `@titlo/core`. **Only one open invoice per agreement:** a new request cancels the previous `Open` one, so two unpaid invoices can't race and leave one stale.
  - **Holds:** the payment hash is `x_last`, with a deadline. The lender settles (`/holds/{day}/settle`, where day = link index j) or cancels (`/holds/{day}/cancel`). A **tracker** polls `get_invoice` every 2 s. It applies payments, records receipts, and **cancels Received holds whose deadline has passed** (Correction 6).
  - **Returns:** cancel any held payments (automatic refund). Refund already-settled units with a lender → buyer **keysend** carrying `custom_records` (agreement id, reason). The refund is capped at the amount paid. Refund details are kept by the API, because the receiver can't read the records (Correction 5).
  - **Tender:** records a refused or attempted payment (amount, method, note, timestamp, record hash). It goes on-chain in Phase 4.
  - **Status:** units paid, amount paid (deposit + units × price), remaining, and `protected` when paid ≥ threshold × HP price. **UNVERIFIED:** whether the deposit counts toward the threshold. Pending the product doc.
  - **Auth:** bearer tokens `API_BEARER_LENDER` and `API_BEARER_BUYER` from `.env`. Errors use `{ "error": { code, message, details } }` with codes `invoice_exists`, `hold_expired`, `not_authorised`, `limit_exceeded`, `invalid_input`, `not_found`.
- **Gate (`services/api/scripts/e2e-live.ts`, against the live nodes; buyer-test plays the buyer wallet):**
  1. Create an agreement.
  2. Request a 3-unit invoice; buyer-test pays it; status shows `units_paid=3`; the buyer's preimage verifies against `x_0`.
  3. Request a hold; buyer-test pays; status `Received`; lender cancels it through the API; the buyer's payment is `Failed` and refunded; `min_units` becomes 2.
  4. Request a return; a 1-unit keysend refund reaches buyer-test.
  5. Record a tender, then read it back.

### Deploy
- **Code** goes to `/opt/titlo/app` (tarball of the workspace) and is installed with `pnpm install --frozen-lockfile`. The service is `titlo-api.service` (systemd, `MemoryMax=300M`), listening on **127.0.0.1:8840** only. It uses 78 MB.
- **First start failed** with `status=203/EXEC`: `tsx` lives in `services/api/node_modules/.bin` under pnpm workspaces. The fix was the `ExecStart` path.
- **Secrets:** `/opt/titlo/secrets/api.env` (mode 600) holds `LENDER_STORE_KEY` and the two bearer tokens, generated on the VPS with `openssl rand` and never printed.
- **Store:** `/opt/titlo/data/api-store.json` (mode 600, directory 700) contains only `seedEnc` (AES-256-GCM, 80 bytes base64) and no plaintext seed. Checks after the run: `GET /agreements/{id}` contains `seedEnc` 0 times, and the journal contains `Bearer` tokens 0 times (Fastify logger redacts `authorization`).

### Gate run: `services/api/scripts/e2e-live.ts` (live testnet; buyer-test node is the buyer wallet)
```
$ tsx scripts/e2e-live.ts
15:22:54 PASS auth: POST /agreements without lender token -> 401 not_authorised
15:22:54 PASS agreement created, seed not exposed id=0x9d5caae08f873bdd3d6a171d3abd829dd533d8aa0bc09ebfe664603d8fd0ad0c x0=0xd9f04c58a618bcbb0eeb0717449f2568647bc8ce301f29da8889f18fe6431522
15:22:54 invoice 3 units amount=300000000 payment_hash=0xdb06c2181ee2ab6abe78b8e5b8a8771ae84347f210592fb00875eb4a396e15f9 link_index=3
15:22:57 PASS 3 units paid via Fiber, API status units_paid=3 buyer_preimage=0x90ad2498eac757c7e240a9ad5bee19467198a6ac1ad8a5756cae017ab963c9ce total_paid=500000000
15:22:57 PASS buyer's preimage verifies against x0 as j=3; tampered index j=2 rejected
15:22:57 hold day=4 payment_hash=0x90ad2498eac757c7e240a9ad5bee19467198a6ac1ad8a5756cae017ab963c9ce deadline=2026-12-17T16:22:57.429Z
15:22:58 PASS new invoice blocked while hold pending (hold_pending)
15:23:00 PASS hold cancelled via API -> buyer payment Failed and balance restored (InvoiceCancelled) buyer local before=88698700000 after=88698700000
15:23:00 PASS burnt hash forces min_units_next_invoice=2
15:23:01 PASS return processed: keysend refund reached buyer refund_payment_hash=0xc6df5a6e1787a775a51e99322e4b7f393998777bee3164b346aefbf3e94dc49c amount=100000000 buyer +100000000
15:23:01 PASS refund larger than paid is refused (limit_exceeded)
15:23:01 PASS tender recorded and readable tender_id=e1d5f8ff-1044-46b9-8185-11cbf55e740e record_hash=0x62e4337d82e57745854f1fc0ba6181df3d545bcb99b1de431240f2ba21ed4093
15:23:01 FINAL STATUS {"agreement_id":"0x9d5c…ad0c","network":"testnet","units_paid":3,"units_total":10,"instalments_paid":"300000000","refunded":"100000000","deposit":"200000000","total_paid":"400000000","hp_price":"1200000000","remaining":"800000000","threshold":"1/2","protected":false,"min_units_next_invoice":2,"holds_pending":[],"completed":false}
15:23:01 E2E RESULT: PASS
exit=0
```
- **The chain works end to end.** The hold for day 4 used `payment_hash = x_3`, which is exactly the preimage the buyer got for unit 3 (`0x90ad…c9ce`).
- **Every gate requirement is met:** 3 units paid, a hold cancelled and auto-refunded, a return processed with a keysend refund, and a tender recorded. Auth, validation, `hold_pending` and `limit_exceeded` errors use the §6.8 envelope.
- **Not in this phase:** webhooks (Phase 11), grace, share, rebates, statements (Phase 2b) and on-chain records (Phase 4).

### Gate result
**Phase 3: PASS.**

---

## Phase 4: CKB records via CCC (MUST)

Started 2026-12-17 ~16:35 UTC with Maris's go-ahead.

### CCC API verified (`@ckb-ccc/core` 1.25.0, `dist.commonjs/barrel-a4301c0e.d.ts`)
- `class SignerCkbPrivateKey(client, privateKey)`: `.publicKey`, `getRecommendedAddressObj()`, `signMessage(msg) → Signature {signature, identity, signType}`, `sendTransaction(tx)`.
- `static Signer.verifyMessage(message, signature)`.
- `Transaction.from({ outputs, outputsData })`, `completeInputsByCapacity(signer)`, `completeFeeBy(signer, feeRate?)`, `hash()`.
- `Client.getTransaction(hash) → { transaction, status, blockNumber, blockHash }`. Indexer filter supports `outputData` + `outputDataSearchMode: "prefix"`.
- **Checked empirically:** an output with no capacity gets its occupied size automatically. A 100-byte data cell came out at `16100000000` shannons = 161 CKB (61 + 100).

### Plan
- **Lender wallet:** a new testnet-only secp256k1 key in `/opt/titlo/secrets/ckb-lender.env` (mode 600), generated on the VPS and never printed. It's funded from the faucet. It's separate from the Fiber node key, which fnn keeps encrypted.
- **Record format:** one data cell per record, owned by the lender's lock. Data is `"TITLO" 0x01 <kind byte> <UTF-8 JSON>`, prefix-searchable through the indexer. Kinds: 1 agreement, 2 anchor, 3 protected, 4 tender, 5 return.
  - **Agreement:** `agreement_id, lender_pubkey, lender_node_pubkey, x0, unit_price, n, cash_price, hp_price, deposit, buyer_lock_hash, asset_type, threshold, network`, plus `lender_sig`. The signature is CCC `signMessage` over `"titlo-agreement-v1:" + canonical JSON` (the fields without the signature).
  - **Anchor:** `agreement_id, j, commitment = SHA256(x_j ‖ salt)`. The salt stays in the API and is given out with the receipt.
  - **Protected:** `agreement_id, j, x_j`, written when `j × unit_price + deposit ≥ threshold × hp_price`.
  - **Tender / return:** the API record plus its `record_hash`.
- **`packages/ckb`:** encode/decode, signing and verification, `writeRecord` (tx build → complete inputs → fee → send → wait for commit), and `readRecord(txHash)`.
- **API:** writes the agreement cell on create; anchor, tender and return cells on demand (`POST /agreements/{id}/anchor`, `/tender`, `/returns`); the protected cell when the threshold is crossed. `POST /verify` gains a chain mode: it fetches the agreement cell by tx hash, checks the lender signature, checks the receipt against the on-chain `x0`, and checks the anchors.
- **Gate:** tx hashes visible on testnet.explorer.nervos.org for an agreement, an anchor, a protected cell, a tender and a return. The verifier reads them back from chain (not from the API store) and validates a real receipt.

### Lender CKB wallet
- Address `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqwjasp9fqxhm57nccx2528632vg35cpdpqf3dvcq`.
- Pubkey `0x02cddf9b1401d171507c6db218d0161f90fff46baea33b163f881d7919d1005548`; lock hash `0x92aba569…37cc2a`.
- Key is in `/opt/titlo/secrets/ckb-lender.env` (mode 600, never printed).
- Faucet claim: 100,000 testnet CKB, confirmed on-chain at 15:32:45 UTC.

### Unit tests (`packages/ckb`)
`pnpm --filter @titlo/ckb test` → 6/6 pass:
- canonical JSON
- encode/decode round-trip; prefix `0x5449544c4f0101`
- non-Titlo data ignored
- valid signature verifies
- tampered x0 / hp_price / buyer lock fails
- other-key signature fails, and swapped record kind fails

### GATE: `services/api/scripts/e2e-chain.ts` on beam, 2026-12-17 15:37–15:38 UTC: PASS (exit 0)
Test agreement `0x9c9aa693…07a0ac`: solar, N=4, unit 1 CKB, deposit 1, HP 5, threshold 1/2. Fiber payment for 2 units: `payment_hash 0xbc02b44e…388e05`; buyer receipt `x_2 = 0x0c5984c6…a27b1f`.

| Record | Tx (testnet explorer) | Block |
|---|---|---|
| agreement | [`0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3`](https://testnet.explorer.nervos.org/transaction/0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3) | 23418166 |
| protected (auto at j=2) | [`0xe5bbe187902e3d9ecc3b275ee52d3b8eaa00c7ee26183841e31e466490f4a181`](https://testnet.explorer.nervos.org/transaction/0xe5bbe187902e3d9ecc3b275ee52d3b8eaa00c7ee26183841e31e466490f4a181) | 23418169 |
| anchor j=2 | [`0x4fa9a7e2531da3facaf716182ba4b70a0ec9923df10ed5646623d960c66e968c`](https://testnet.explorer.nervos.org/transaction/0x4fa9a7e2531da3facaf716182ba4b70a0ec9923df10ed5646623d960c66e968c) | 23418172 |
| tender | [`0x347714951fdfd92472d4115da1c86215c91b15c425dfdbdd86df94946c64b737`](https://testnet.explorer.nervos.org/transaction/0x347714951fdfd92472d4115da1c86215c91b15c425dfdbdd86df94946c64b737) | 23418175 |
| return | [`0xc03439b907dbe07e043264cbdc1201f433d529147679a23b70e41f5f75c1e3a9`](https://testnet.explorer.nervos.org/transaction/0xc03439b907dbe07e043264cbdc1201f433d529147679a23b70e41f5f75c1e3a9) | 23418178 |

**Chain reads.** An independent reader fetched every tx from the CKB testnet RPC, decoded it and checked the lender signature: kind correct, `committed`, `lender_sig_valid=true` for all 5.

**Verifier.** `POST /verify/chain` reads the agreement from chain, not from the API store:
- The real receipt x_2 is proven against the on-chain x0 with a valid lender signature: `total_paid_proven=300000000` ≥ ½ × 500000000 → Protected.
- The anchor commitment SHA256(x_2‖salt) matches the on-chain anchor.
- The protected record's link verifies against x0.

**Tamper cases, all rejected:**
- the same receipt claimed as j=3
- a forged link
- a wrong anchor salt (commitment mismatch)
- a tender tx passed off as an agreement → 404

**Explorer check (browser).** The agreement tx shows block 23,418,166, 24 confirmations, fee 0.0002648 CKB, 1,645,266 cycles. Output #0 is the 921 CKB record cell owned by the lender.

**Regression.** Phase 3 `e2e-live.ts` re-run at 15:38–15:39: all checks PASS.

**Secret checks:**
- `seedEnc` appears only in the store file (3 agreements), and 0 times in API responses.
- No bearer tokens or private keys appear in the API logs.

### Notes and decisions
- **Record cells lock their capacity.** An agreement cell is ~921 CKB (the signed JSON is ~860 B); smaller records run ~200–400 CKB. The capacity stays owned by the lender and can be reclaimed by consuming the cell later. A 100k CKB wallet covers roughly 150+ records, and more can be claimed from the faucet (300k per month per address).
- **CKB writes are serialised** through one queue in the API, so two writes from the single lender wallet can't race for the same input. A failed write is retried once after 8 s.
- **Buyer lock hash.** In the gate, the buyer-test node's funding lock hash stands in for the buyer's lock. In Phase 5 this becomes the JoyID lock.
- **Record signatures** use the lender's CKB key (CCC `signMessage`, secp256k1), not the Fiber node key. The agreement record carries both pubkeys.

---

## Phase 5: buyer web app with fiber-js, JoyID and WSS (MUST)

Started 2026-12-17 ~16:40 UTC, after Maris chose Caddy for WSS.

### Plan
- **Hub WSS through Caddy.** The existing `edge-caddy` container (host network, `/opt/edge/Caddyfile`) gets two sites:
  - `titlo-hub.16-61-50-207.sslip.io` → `reverse_proxy 127.0.0.1:8228`. fnn v0.10.1 also accepts WebSocket on its P2P port: `reuse_port_for_websocket`, default `true` (`crates/fiber-lib/src/fiber/config.rs` L446–454, `network.rs` L8544–8558). No fnn config change is needed and RPC stays on 127.0.0.1.
  - `titlo.16-61-50-207.sslip.io` → `/api/*` goes to 127.0.0.1:8840, everything else to Next.js on 127.0.0.1:3200.
- **`apps/web` (Next.js 16.5.3, React 19.3.1).** Built locally and deployed as a standalone build (`infra/deploy-from-dev.sh`), because the shared VPS has no swap. Runs under the `titlo-web` systemd unit.
  - `/a/<id>` contract page: terms, a plain-language summary, the progress bar, and **JoyID** acceptance (`@ckb-ccc/joy-id` 1.2.9, `JoyId.CkbSigner`, `signMessage`). The API verifies the signature with CCC `Signer.verifyMessage` (JoyId sign type), then writes the agreement cell carrying the buyer's lock hash and the signed acceptance. This page also pre-fetches the 16.6 MB fiber-js bundle.
  - `/a/<id>/pay`, cross-origin isolated (COOP `same-origin` + COEP `require-corp`):
    - Runs the browser node with `@nervosnetwork/fiber-js` 0.10.1. Its node key is encrypted with WebAuthn PRF, falling back to a passphrase.
    - Connects to the hub over WSS.
    - Opens its channel, then pays Today / 3 days / 1 week.
    - Shows the receipt (its own `payment_preimage`) and passes it to the bike controller.
  - `/sim/bike/<id>`: the simulated controller (badge "Simulated"). It stores x_last and j_last and accepts a link only if ≤2000 SHA-256 hashes reach x_last.
- **API additions:**
  - A per-agreement buyer token, returned once and carried in the share-link fragment `#k=`; only its SHA-256 is stored.
  - `GET /agreements/{id}/acceptance-message`, `POST /agreements/{id}/accept`, `POST /agreements/{id}/node`, `POST /agreements/{id}/node-funding`, `GET /hub`.
- **Gate:** a real browser payment over WSS → receipt → simulator unlocks (screen recording by Maris; JoyID needs Maris's passkey).

### Corrections
8. **WSS uses Caddy, not nginx (Maris approved, 2026-12-17).** build spec §6.2 says nginx stream + TLS on 443, but port 443 on the shared beam VPS is owned by `edge-caddy`. Caddy's `reverse_proxy` performs the WebSocket upgrade to fnn's P2P port, which accepts WS on that same port.
   - **Evidence:** an HTTP/1.1 upgrade through Caddy returns `101`.
   - **Shared config:** backed up to `/opt/edge/Caddyfile.bak.titlo.<ts>`. Validated and reloaded. The other six sites returned identical status codes before and after.
9. **fiber-js requires `SharedArrayBuffer`** (`src/index.ts` L22–39). Its page must therefore be cross-origin isolated, and COOP `same-origin` breaks JoyID's popup flow. JoyID runs on the non-isolated contract page and the node on the isolated pay page.
10. **Channel funding fallback** (build spec allows a fallback; logging which one).
    - The hub can't simply open a channel to the browser: an auto-accepting acceptor contributes about 99 CKB of its own (`DEFAULT_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT = MIN_OCCUPIED_CAPACITY + DEFAULT_MIN_SHUTDOWN_FEE`, config.rs L28–36), so the browser node needs on-chain CKB anyway.
    - **Used for the demo:** the lender wallet sends 600 testnet CKB once per agreement to the browser node's own CKB key, and the browser node opens a 500 CKB channel to the hub itself.
    - JoyID external funding remains the target (not built yet).
11. **Routing for a fresh browser node.** Its gossip graph lags. After about 5 minutes it had 417–477 of the 954 channels and not the hub↔lender one, so `send_payment` failed with "no path found". Fix: `GET /hub` returns a `hop_hints` entry (README v0.10.1 `send_payment.hop_hints`: hub pubkey, hub→lender channel outpoint, hub fee rate 0x3e8 ppm, tlc_expiry_delta 0xdbba00), and the pay page passes it.
12. **The WSS peer can drop.** Right after connecting, the first `open_channel` failed with "feature not found, waiting for peer to send Init message", and `list_peers` no longer showed the hub. Fix: `connect_peer` + retry, plus a 5 s peer watchdog on the pay page (build spec §4.1 auto-reconnect).

### Evidence so far (browser pane, isolated pay page, 2026-12-17 ~16:57 UTC)
- `crossOriginIsolated=true`. fiber-js 0.10.1 module loaded in 3.9 s and the node started in 4.3 s (`03e74d22…34b920`, v0.10.1). **Connected to the hub over WSS** 2.1 s later.
- Starter funds to that node's CKB key: [`0xdccb80bd49d4f3b0fd2ad90f8cb74f6138a5fdc141acc0dbc64e30bb8248d8da`](https://testnet.explorer.nervos.org/transaction/0xdccb80bd49d4f3b0fd2ad90f8cb74f6138a5fdc141acc0dbc64e30bb8248d8da) (600 CKB).
- `open_channel` from the browser to the hub → `ChannelReady`. Funding outpoint tx `0x29e6b72ccb329b8470e40400ff49e5e53589da28b83e773c913cb66983dbb2ba`; local balance 400 CKB.
- The first `send_payment` failed with "no path found", leading to Correction 11.
- **Lost test channel.** That diagnostic node used throwaway in-page keys. The browser pane was closed during a session interruption, so the node and its channel (500 testnet CKB) can't be resumed. It's testnet only, and the hub can force-close its side later. The app itself keeps keys encrypted in localStorage (PRF or passphrase) precisely so the node survives reloads.
- **Connectivity.** From ~20:30 UTC the dev machine intermittently can't reach the VPS or `testnet.ckbapp.dev`, while GitHub stays reachable. Deploys are waiting on that.
13. **Hop hints need trampoline-enabled invoices.** Fiber v0.10.1 rejects payer `hop_hints` with "invoice does not support hop hints" unless the invoice has the trampoline feature (`crates/fiber-lib/src/fiber/payment.rs` L512–519). `allow_trampoline_routing` is only an invoice feature flag (`invoice_impl.rs` L133–141), and the lender node accepts it. `@titlo/core` invoice builders now always set `allow_trampoline_routing: true`.
    - Core tests 30/30 pass.
    - Phase 3 `e2e-live.ts` re-run at 21:31–21:32 UTC: all PASS.
14. **Burnt hash blocks one day count.** After an unpaid invoice is retired, its hash is burnt, so one specific day count becomes unpayable (here "3 days" after x_2 was burnt; 1, 2 and 4 stay payable). The API correctly answers `invoice_exists`. The pay page now steps up to the next payable count and shows the actual units and amount.
15. **`payment_preimage` in fiber-js.** fiber-js 0.10.1's TypeScript type `GetPaymentCommandResult` omits `payment_preimage`, but the WASM node's `get_payment` returns it at runtime (seen below). The pay page reads it and falls back to the lender's receipt list only if it's absent.

### Evidence: real browser payment over WSS (browser pane, isolated pay page, 2026-12-17 21:2x UTC)
- **Diagnostic agreement** `0x583670ad…1e2fd`, x0 `0xa9af9051…9500ea`.
- **Browser node** `03c7f0e3…813501` started, then **connected to the hub over WSS** at 8.0 s.
- **Starter funds:** [`0xc312b3f740de880fdff14ffc2031fd9a10913b5106f8d70bbacf57718ba04414`](https://testnet.explorer.nervos.org/transaction/0xc312b3f740de880fdff14ffc2031fd9a10913b5106f8d70bbacf57718ba04414).
- **Channel:** `open_channel` (first try) → funding tx `0x0cf34f83c6359a426aaeab19558ccce14dffcaea7cef6d8c62a677d94427f7fe`, committed in block 0x1655fa1 → **ChannelReady**, local 400 CKB.
- **Route check:** a throwaway trampoline invoice (random preimage, not a receipt) paid with the `/hub` hop hint → `Success` in 1.2 s, fee 0x186a0.
- **API invoice:** 4 units, 8 CKB, `payment_hash 0xc9a914094e6fc217abeb4aa7d1732e7636d184a7d381f8e05ad1b3aac5f40fe2`. Paid from the browser node → **`Success` in 1.1 s**, fee 0xc3500.
- **Buyer's own receipt** from its `get_payment`: `payment_preimage x_4 = 0x33cfb64c5ef1d4608dac363319f2e3a377733881e5c5fe29b777659a9fbf6849`. SHA-256(x_4) equals the payment hash.
- **API:** `units_paid=4`, `total_paid=1800000000`. `POST /verify {j:4}` → `valid:true, units_proven:4`.
- **Bike simulator UI** (`/sim/bike/<id>`, badge "Simulated"):
  - x_4 entered as j=3 → "Rejected: link does not hash to the stored x_last".
  - x_4 entered as j=4 → **"Accepted: verified with 4 SHA-256 hashes"** → **Unlocked**, paid until 21/12/2026 22:34.
  - In-page check: a forged link is also rejected.
- **Deploys:** `infra/deploy-from-dev.sh` builds locally and ships. `titlo-api` and `titlo-web` are both active.

### Gate status: PARTIAL, waiting on Maris
- **Proven by me:** a real browser payment over WSS → receipt → simulator unlocks.
- **Still needed for the gate as written:**
  - The full UI flow on a phone: JoyID passkey acceptance → Create node → Open channel → Pay → Receipt → Simulator.
  - The screen recording.
- **Why I can't do it:** both steps need Maris's passkey and device, and the share link carries a buyer bearer token, which I don't enter into non-local sites.
- **Fresh demo link:** in `/opt/titlo/data/demo-link.txt` on the VPS (mode 600).

---

## Phase 6: bike simulator and verifier (MUST)

Started 2026-12-17 ~21:45 UTC with Maris's go-ahead. Phase 5's JoyID screen recording is still pending from Maris.

### Plan
- **`packages/ckb` `verifyReceipt(client, …)`**, shared by the API and the browser.
  - Reads the agreement cell from CKB testnet by tx hash and checks the lender signature.
  - Hashes the receipt j times to reach the on-chain x0.
  - Optionally checks anchors (SHA256(x_j‖salt) against the signed anchor cell) and the protected record.
  - Computes the totals proven and the threshold status.
- **`/verify` web page (public).**
  - Input: a receipt pasted as a share link or JSON, a scanned QR (`BarcodeDetector` where the browser has it), or manual fields.
  - It verifies **in the browser** against a public CKB testnet RPC, so it doesn't trust the Titlo server.
  - It shows the totals, the threshold, the Protected status, and the explorer links.
- **Signed day passes (§6.5).**
  - Grace: `POST /agreements/{id}/grace` (buyer) gets a day pass signed by the lender's CKB key, under a policy of at most 3 grace days per agreement and passes of 1–3 days.
  - The bike controller checks the signature against the lender pubkey it stores (CCC `Signer.verifyMessage`).
  - The controller already has a grace window, locking after it, and permanent unlock at j=N.
- **Gate:**
  - A live script plus the browser verifier page validate a real Fiber receipt (Phase 4 agreement `0x9c9aa693…`, x_2 from the buyer node) against CKB testnet.
  - A tampered receipt is rejected: wrong j, forged link, wrong salt, and a non-agreement tx.
  - A forged or tampered day pass is rejected.

### Corrections
16. **Turbopack and `.js` import suffixes.** Next 16 / Turbopack can't resolve the `./x.js` specifiers that the TypeScript-source workspace packages used ("Module not found: Can't resolve './chain.js'"). Both `packages/core` and `packages/ckb` already use `moduleResolution: Bundler`, so their relative imports are now extensionless.
    - tsc, tsx and vitest still pass: core 30/30, ckb 11/11.
17. **What the browser verifier talks to.** CCC `ClientPublicTestnet` (1.25.0) uses `wss://testnet.ckb.dev/ws`, falling back to `https://testnet.ckb.dev/` and `https://testnet.ckbapp.dev/` (`dist/barrel-3180c79b.mjs`). The `/verify` page therefore reads CKB through a public node over WebSocket. Its Resource Timing list shows no request to the Titlo API or any other HTTP host while verifying.

### GATE: 2026-12-17 ~21:45–21:50 UTC: PASS
**1. Live script** `packages/ckb/scripts/verify-gate.ts` on beam, using chain data only:
- **Valid:** the real receipt x_2 (`0x0c5984c6…a27b1f`, the buyer-test node's own `payment_preimage` from the Phase 4 Fiber payment) verifies against the on-chain agreement [`0x0da49e4f…63d3`](https://testnet.explorer.nervos.org/transaction/0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3), block 23418166. Lender signature valid; `total_paid_proven 300000000 / 500000000`; threshold 1/2 → Protected.
- **Anchor:** the commitment SHA256(x_2‖salt) matches the signed anchor cell.
- **Protected record:** its link verifies against x0.
- **Tampered inputs, all rejected:**
  - j=3 → "hashing the receipt 3 times does not give the on-chain x0"
  - one hex digit changed → rejected
  - j=99 beyond N=4 → rejected
  - wrong anchor salt → no match
  - tender tx passed as an agreement → `not_found`
- Output: `VERIFY GATE: PASS`.

**2. Browser** (`https://titlo.16-61-50-207.sslip.io/verify?a=…&j=2&x=…&p=…`):
- Shows **"Valid receipt"**: block 23,418,166, lender signature valid, 2 of 4 proven, 3 of 5 CKB paid, 2 CKB remaining, Protected (1/2), protected record valid.
- With j changed to 3: **"Not valid"**, "hashing the receipt 3 times does not give the on-chain x0".

**3. Day passes.** `POST /agreements/{id}/grace` (diagnostic agreement `0x583670ad…`) returned a pass signed by the lender's CKB key (`identity 0x02cddf9b…5548`, `CkbSecp256k1`). Grace days used: 1 of 3. In the bike simulator UI:
- The pass edited to `days:3` → **"Rejected: signature does not verify"**.
- The genuine pass → **"Accepted: lender-signed day pass verified"**, day pass until 18/12/2026 22:46.
- Unit tests also cover: another key's signature, a spoofed identity, and the wrong agreement.

**4. Bike controller** (Phase 5 evidence, browser receipt x_4):
- Receipt claimed as j=3 → rejected.
- Receipt as j=4 → "Accepted: verified with 4 SHA-256 hashes" → Unlocked.
- Permanent unlock at j=N and grace-then-lock are implemented in `apps/web/lib/bike.ts` (`bikeMode`).

---

## Phase 7: MCP server and REST docs (MUST)

Started 2026-12-17 ~21:50 UTC with Maris's go-ahead.

### Plan
- **SDK:** `@modelcontextprotocol/sdk` 1.32.2 (version verified in Phase 0). API read from `dist/esm/server/mcp.d.ts` and `streamableHttp.d.ts`: `McpServer.registerTool/registerResource/registerPrompt`, `ResourceTemplate`, `StreamableHTTPServerTransport` in **stateless** mode (`sessionIdGenerator: undefined`; one server and transport per request), and `StdioServerTransport`. A request's bearer token is passed on to tools as `extra.authInfo` (`req.auth`).
- **`services/mcp`:** listens on `127.0.0.1:8850`, published by Caddy at `https://titlo.16-61-50-207.sslip.io/mcp`, with a stdio entry point too. Tools call the REST API and forward the caller's bearer token, so the API's access levels (public / buyer / lender) apply unchanged.
- **Phase 7 tools:**
  - Public: `titlo_verify_receipt` (chain-only, via `@titlo/ckb` `verifyReceipt`), `titlo_get_agreement`, `titlo_get_status`, `titlo_get_statement`.
  - Buyer: `titlo_request_invoice` (returns the invoice for the buyer to confirm in the app and **never pays**), `titlo_request_return`, `titlo_request_grace`, `titlo_share_history`.
  - Resources: `titlo://agreement/{id}`, `…/receipts`, `…/statement`.
  - Prompts: "Explain my contract", "Prepare my dispute pack", "Should I settle or cancel today's hold?".
  - Deferred to their phases: `titlo_check_contract` and `titlo_build_rights_pack` (AI, Phase 10); the lender tools `titlo_create_agreement`, `titlo_settle_day`, `titlo_cancel_day`, `titlo_send_rebate`, `titlo_list_arrears`, `titlo_export_portfolio` (Phase 11).
- **New API routes:**
  - `GET /agreements/{id}/statement`: statement of account from receipts, refunds, tenders and returns, plus the threshold status. The statutory s.6 layout and the s.9(2) refund formula wait for the product doc (UNVERIFIED; not invented).
  - `POST /agreements/{id}/share` (buyer): public verify links, one per receipt.
- **Docs:**
  - `docs/openapi.yaml`, OpenAPI 3.1 generated from the same zod schemas (zod 4 `z.toJSONSchema`).
  - `docs/mcp.md` and `docs/quickstart.md`.
  - curl examples.
- **Gate:** MCP Inspector (CLI mode) lists the tools and runs verify, status and statement on live testnet data.

### Corrections
18. **Inspector CLI.** MCP Inspector 2.19.0's CLI flags were read from `clients/cli/build/index.js`: `--cli <url> --transport http --method … --tool-name … --tool-args-json …`, plus `--format json` and `-q`. With `--format json` the output is wrapped in `{"result": …}`.
19. **Inspector exit codes.** For a tool result with `isError: true`, the Inspector CLI also prints `tool_is_error` to stderr and exits non-zero.

### GATE: 2026-12-17 ~22:00 UTC: PASS (committed 22:06 UTC)

**Setup:**
- Client: MCP Inspector 2.19.0 CLI.
- Server: `https://titlo.16-61-50-207.sslip.io/mcp`, the `titlo-mcp` systemd unit on 127.0.0.1:8850 behind Caddy's `handle /mcp*`. The other Caddy sites returned the same status codes before and after the change.

**Lists:**
- `tools/list`: 8 tools — `titlo_verify_receipt`, `titlo_get_agreement`, `titlo_get_status`, `titlo_get_statement`, `titlo_request_invoice`, `titlo_request_return`, `titlo_request_grace`, `titlo_share_history`.
- `resources/templates/list`: `titlo://agreement/{id}`, `…/receipts`, `…/statement`.
- `prompts/list`: "Explain my contract", "Prepare my dispute pack", "Should I settle or cancel today's hold?".

**Live calls** (agreement `0x9c9aa693…a0ac`; its agreement cell `0x0da49e4f…63d3` is at block 23418166):
- `titlo_verify_receipt` with x_2, j=2 → `VALID: receipt proves 2/4 instalments; paid 3 CKB (testnet) of 5 CKB (testnet); Protected.` Lender signature valid.
- `titlo_verify_receipt` with j=3 (tampered) → `NOT VALID: hashing the receipt 3 times does not give the on-chain x0`.
- `titlo_get_status` → `2/4 instalments; paid 3 CKB (testnet) of 5 CKB (testnet); Protected (1/2): yes.`
- `titlo_get_statement` → payments `[(j=2, 2 units, 200000000)]`, 1 return, 1 tender. Totals: deposit 100000000 + instalments 200000000 = 300000000; remaining 200000000. Protected 1/2, protected tx `0xe5bbe187…a181`.
- `resources/read titlo://agreement/…/receipts` → 1 receipt.

**Access checks:**
- `titlo_share_history` with no token → `isError`, `not_authorised: buyer bearer token required`.
- The same call with the buyer key, run on the VPS → 1 receipt with a `/verify?a=0x0da49e4f…` link.

**REST:** every public curl example in `docs/api.md` returns 200 against the live API. `/verify` and `/verify/chain` are both valid for x_2.

**Docs:**
- `docs/openapi.yaml`: 21 operations, generated from the zod schemas by `services/api/scripts/gen-openapi.ts`.
- `docs/mcp.md`, `docs/quickstart.md`, `docs/api.md`.

**Not run:** the Phase 3 `e2e-live` regression. This phase's API changes only add routes (statement, share), and tsc passes.

**Deferred** (logged in the plan):
- AI tools: Phase 10.
- Lender MCP tools and webhooks: Phase 11.
- s.6 statutory format and the s.9(2) formula: waiting on the product doc.

---

## Phase 8: titlo-lock, title and deposit release (SHOULD)

Started 2026-12-17 ~22:10 UTC with Maris's go-ahead. (Earlier "~UTC" estimates in this log were read from a UTC+1 clock; the commit times are authoritative.)

### Plan and toolchain
- **Rust:** 1.96 with the `riscv64imac-unknown-none-elf` target. `ckb-std` is pinned to 1.1.0 with features `allocator`, `ckb-types` and `dummy-atomic`, and no `libc`, so no C compiler or clang is needed (read from `build.rs`). `sha2` 0.11 has `default-features = false`.
- **Build flags:** `-C target-feature=+zba,+zbb,+zbc,+zbs -C passes=lower-atomic`, from the cryptape/ckb-script-templates README section "Molecule uses bytes crates".
- **ckb-debugger:** v1.1.2, the official `nervosnetwork/ckb-standalone-debugger` release for Windows. Its sha256 `1b03e2b6…b690` matches the published checksum file.
- **Spore:** `@ckb-ccc/spore` 1.6.18 (depends on `@ckb-ccc/core` 1.25.0), read from `dist`:
  - `createSpore({signer, data, to, tx})`, `findSpore`, `getSporeScriptInfo`.
  - `assembleTransferSporeAction` and `injectCobuild` from `@ckb-ccc/spore/advanced`.
  - The testnet Spore V2 script info has `cobuild: true`.

### Corrections
20. **No `-a` flag.** `-C target-feature=-a` alone fails, with LLVM reporting "Cannot select AtomicLoadAdd" in `bytes`. The templates' `passes=lower-atomic` works.
21. **Empty witnesses.** An empty witness (`0x`) is not valid `WitnessArgs`. titlo-lock treats a missing or unparseable witness as co-sign mode, which is safe because that path still needs both the lender's and the buyer's lock inputs.
22. **Deposit cell minimum.** A titlo-lock cell occupies 153 bytes, so it needs at least 153 CKB. The deposit cell therefore holds max(deposit, 160 CKB) of lender-funded testnet CKB.
23. **Fee cap added.** Fiber routing nodes learn x_N when the final payment settles. Path (a) already forces every output to the buyer. A fee cap was added (outputs must keep at least group input − 1 CKB) so that nobody holding x_N can burn the deposit as a fee.

### Script: `contracts/titlo-lock` (31,424 bytes)
- **args** (112 bytes) = `x0 | n u64 LE | buyer_lock_hash | lender_lock_hash | timeout_since u64 LE`
- **Path (a)**, witness `0x00‖x`: SHA256^n(x) == x0, every output is locked by the buyer's lock, and the fee is at most 1 CKB.
- **Path (b)**, witness `0x01` or empty: inputs include both the lender's lock and the buyer's lock (co-sign).
- **Path (c)**, witness `0x02`: a lender input is present, and every input in the group has since ≥ `timeout_since` (`ckb_std::since::Since` comparison).
- `MAX_N` = 20000.
- The binary is in `packages/ckb/assets/titlo-lock.bin` (sha256 `067af543b96e0e4d385fbdfee89620d73b24f0b33e9fec221159b3f6e4f0240a`). code_hash (data2) is `0x1b7a1e02230d1fa2e9707dc665feed686b553528c9435721a0b7f9832924e068`.

### ckb-debugger results (`packages/ckb/scripts/lock-debugger-test.ts`): 18/18 PASS

| case | exit | cycles |
|---|---|---|
| a: x_N releases title+deposit to buyer (N=30) | 0 | 128,321 |
| a: change also to buyer | 0 | 129,877 |
| a: fee = 1 CKB cap | 0 | 125,647 |
| a tamper: x_{N-1} / random x | 12 | 120,781 |
| a tamper: output to someone else / all to lender | 13 | 123,936 / 122,380 |
| a tamper: deposit burnt as fee | 18 | 125,649 |
| a tamper: witness too short | 11 | 19,104 |
| b: lender + buyer co-sign (witness 0x01 / empty) | 0 | 25,515 / 23,616 |
| b tamper: lender only | 14 | 24,550 |
| c: lender after timeout (since == timeout) | 0 | 23,002 |
| c tamper: since below timeout / no lender / no timeout configured | 15 / 14 / 16 | ~21K |
| a: N=365 | 0 | 1,257,612 |
| a: N=2000 | 0 | 6,782,277 |

Cost is about 3.4K cycles per SHA-256 link. Even N=2000 is about 0.2% of the 3.5B-cycle block limit.

### GATE: 2026-12-17 22:19–22:22 UTC: PASS (`packages/ckb/scripts/phase8-gate.ts`, on beam)
- **titlo-lock code cell:** [`0x2171528a…d14d`](https://testnet.explorer.nervos.org/transaction/0x2171528a06b984c481d61b6547cf7c12f7ce411899213b1087768e635a80d14d) index 0. Recorded in `/opt/titlo/data/titlo-lock-deployment.json`.
- **First run:** the mint failed with `TransactionFailedToResolve`. The API had spent the same lender change cell to write the agreement record. The gate now waits for that record and retries. The API itself serializes all lender txs (`chainTask`). That run's agreement `0xbcc27…` was left without a title.
- **Agreement** `0xbda4af6c…7a20` (N=3).
- **Mint:** title Spore `0xf7760a2a…8957` plus a 200 CKB deposit under titlo-lock, tx [`0xabd6735f…d1ec`](https://testnet.explorer.nervos.org/transaction/0xabd6735f0ac9ecfdd7cd2611962e28f12ed20bf7976f66b3a913d621fae7d1ec).
- **Final payment:** the buyer-test node paid 3 units over Fiber (payment_hash `0xbcfd8920…d5a5`). Receipt x_3 = `0xe39152e2…2c19`.
- **Rejected by the CKB testnet node:**
  - Release with x_2 → `TransactionScriptError { source: Inputs[0].Lock, cause: ValidationFailure: … error code 12 }`.
  - Release with x_3 to the lender's lock → `… error code 13`.
- **Release with x_3:** [`0x7fe94881…e1b6`](https://testnet.explorer.nervos.org/transaction/0x7fe94881a7e2067bb1b131dc67330e35aed4747d083824d3098995a0a3abe1b6). The Spore is now under the buyer's lock (the buyer-test node's funding lock) and the deposit output of 199.999 CKB goes to the buyer.
- **Spore V2:** it accepts the transfer with titlo-lock's WitnessArgs at index 0 and the cobuild `TransferSpore` action appended after the inputs' witnesses.
- Output: `PHASE 8 GATE: PASS`.

### Product flow (`services/api/scripts/e2e-title.ts`): 2026-12-17 22:26–22:29 UTC: PASS
- **Mint:** after the buyer's signed acceptance, the API tracker minted the title and deposit by itself, through the serialized lender tx queue. Accepted 22:27:32 ([agreement tx](https://testnet.explorer.nervos.org/transaction/0xd87ddcabac7b0e79eaa61be7b3599425375219138d38c02ec55612cfc2348549)); minted 22:28:12, Spore `0x4129d034…b75f` ([mint](https://testnet.explorer.nervos.org/transaction/0x46eebc72b82bd6a5b30ffe6f2d41d263609ad34107e8a3a9e9a2ec4481242ae9)), deposit 160 CKB.
- **Refused by `POST /agreements/{id}/release`:** a wrong receipt is refused off-chain first (400), and a release before completion is refused (400).
- **Release:** after 2 Fiber instalments, the API released by itself at 22:29:12 ([release](https://testnet.explorer.nervos.org/transaction/0xc0533cc26fb4cd64807cca8e7d0256d64840c0d72b093c94daede537ac8c28d2)). The Spore (542 CKB) and the deposit (159.999 CKB) are on the buyer's lock.
- **Test buyer:** a testnet secp256k1 key (the same `verifyMessage` path as JoyID), kept at `/opt/titlo/secrets/test-buyer-ckb.key` (mode 600).
- **Web:** the contract page's "Title & deposit" card shows "Released to you" with the mint and release explorer links.
- **Product behaviour:** the title is minted on acceptance (§6.3 "minted at signing") and released by the lender backend's tracker once units_paid = N. Anyone holding x_N can also release it via the public route; the chain only pays out to the buyer.

### Not done
- Path (c), the lender reclaim, is tested only in ckb-debugger, not on-chain; it needs a 30-day relative timelock.
- Path (b), co-sign, is also tested in ckb-debugger only.

---

## Phase 11: lender MCP tools and webhooks (SHOULD)

Started 2026-12-17 ~22:38 UTC with Maris's go-ahead.

### Plan
- **Caps and audit:** enforced in the API (`services/api/src/audit.ts`), so REST and MCP behave the same.
  - Each lender key has its own caps: rebate per call, rebates per day, and settle + cancel per day.
  - Every settle, cancel and rebate is appended to `/opt/titlo/data/audit.jsonl` (mode 600), refusals included.
  - A second lender key, `agent` (`API_BEARER_LENDER_AGENT`, generated on the VPS and never printed), has tight caps: 1 CKB per call, 2 CKB per day, 20 hold actions per day. It is meant to be handed to an AI assistant.
- **Webhooks** (`services/api/src/webhooks.ts`): HMAC-SHA256 over `"<t>.<raw body>"` in `Titlo-Signature: t=…,v1=…`, with 4 attempts. Subscriptions are stored in `/opt/titlo/data/webhooks.json` (mode 600). URLs must be https, or http to 127.0.0.1 only.
- **Events emitted:**
  - `payment.received` and `hold.settled` from `refreshInvoice`;
  - `hold.cancelled` and `hold.expired` from `cancelReceivedHold`;
  - `return.requested`, `tender.recorded`, `protected.reached` and `title.released` from their flows.
- **New API routes:** `POST /agreements/{id}/rebates` (keysend with custom_records; the keysend code is shared with returns), `GET /portfolio/arrears`, `GET /portfolio/export` (JSON or `?format=csv`), `GET /lender/usage`, `GET /lender/audit`, and `POST/GET/DELETE /webhooks`.
- **MCP:** six lender tools — `titlo_create_agreement`, `titlo_settle_day`, `titlo_cancel_day`, `titlo_send_rebate`, `titlo_list_arrears`, `titlo_export_portfolio`. They forward the caller's key, so the API's caps apply.
- **Arrears rule** (testnet demo): one instalment due per day from acceptance (or creation), net of grace days.

### GATE: 2026-12-17 22:50:57–22:51:04 UTC: PASS (`services/mcp/scripts/phase11-gate.ts` on beam)
- **Client:** the official MCP SDK client over streamable HTTP, using the **agent** key.
- **tools/list:** 14 tools, including the 6 lender tools.
- **titlo_create_agreement via MCP:** created agreement `0x12dbeac7…eca9`.
- **Hold flow:**
  - Hold for day 1 paid by the buyer-test node, then `titlo_settle_day` via MCP → the buyer's payment is **Success**.
  - Hold for day 2 paid, then `titlo_cancel_day` via MCP → the buyer's payment is **Failed** (held funds released back).
- **Rebate caps (agent key):**
  - 1 CKB → Success.
  - 1.5 CKB → `limit_exceeded` ("rebate above this key's per-call cap").
  - 1 CKB → Success (2 CKB used today).
  - 0.5 CKB → `limit_exceeded` ("…daily cap").
- **Buyer token:** refused on `titlo_send_rebate` with `not_authorised`.
- **Read tools:** `titlo_list_arrears` returned 3 agreements in arrears. `titlo_export_portfolio` returned 11 agreements, including this one.
- **Audit trail for this agreement:** `agent:hold.settle:ok agent:hold.cancel:ok agent:rebate.send:ok agent:rebate.send:refused agent:rebate.send:ok agent:rebate.send:refused`.
- **Webhooks:**
  - The local receiver on 127.0.0.1:8860 got `payment.received`, `hold.settled` and `hold.cancelled`, each verified with the `docs/webhooks.md` check.
  - A replayed delivery with the amount changed in the body → 401 (signature mismatch).
  - A signature made with the wrong secret → rejected.
- Output: `PHASE 11 GATE: PASS`.

### Docs
- New: `docs/webhooks.md` (events, signature scheme, verification code in TS and Python).
- Updated: `docs/mcp.md` (lender tools, keys and caps), `docs/api.md` (new routes and curl examples).
- `docs/openapi.yaml` regenerated: 30 operations.

### Regression: Phase 3 `e2e-live` after Phase 11 (2026-12-17 22:51–22:53 UTC): PASS
All checks pass, including the return refund, which now goes through the shared keysend helper. The refund reached the buyer (`0xd00a3584…7da`, +100000000 shannons), and a refund larger than the amount paid was refused. The hold-cancel refund and the tender record also pass. Output: `E2E RESULT: PASS`.

---

## Phase 9: tNGN xUDT and token channels (SHOULD)

Started 2026-12-17 ~22:57 UTC with Maris's go-ahead.

### Facts verified
- **Fiber v0.10.1 whitelist config:** `ckb.udt_whitelist[]` entries hold `name`, `script{code_hash, hash_type, args}`, `cell_deps[]` (`type_id` script, or `tx_hash`/`index`/`dep_type`) and `auto_accept_amount`.
  - Sources: `config/testnet/config.yml`, `tests/nodes/deployer/config.yml`, and the README types `UdtCfgInfos`/`UdtDep`/`UdtScript`.
  - `args` is matched as a **regex** (`crates/fiber-lib/src/ckb/config.rs` `find_matching_udt`); an exact hex string matches.
- **`auto_accept_amount`** is the minimum UDT funding the *opener* must put in for the peer to auto-accept (`fiber/network.rs` ~L6142). So the token liquidity comes from the opener: buyer-test opens to the hub, and the hub opens to the lender.
- **RPC fields:** `open_channel.funding_udt_type_script`, plus `new_invoice.udt_type_script` and `send_payment.udt_type_script` (README L237, L695, L817).
- **xUDT:** CCC `KnownScript.XUdt` on testnet has code_hash `0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb`, hash_type `type`, and cell dep type_id args `0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae` (from `client.getKnownScript`). It uses owner mode: args = the issuer's lock hash.

### tNGN
- **Issuer:** the lender CKB key. Type script args = `0x92aba569c5ded4db08d80ece42f0e0072909a7cabef5f1faf2ae2c670537cc2a`.
- **Units:** 2 decimals (1 tNGN = 100 units), labelled "tNGN (testnet)" via `fmtTngn`.
- **Mint:** [`0xbca32e7b…f953`](https://testnet.explorer.nervos.org/transaction/0xbca32e7bd2610eaff060998823435d34320a6d60f85714a0e9bdeb845f0cf953) — 10,000,000.00 tNGN each to the hub's and the buyer-test node's funding locks (indexer balances confirmed).
- **Token info:** stored in `/opt/titlo/data/tngn.json`.
- **Code:** `packages/ckb/src/tngn.ts` and `scripts/issue-tngn.ts`.
- **Whitelist:** added on hub, lender and buyer next to RUSD, with `auto_accept_amount: 100000` (1,000 tNGN). Configs were backed up to `config.yml.bak.phase9.<ts>`. After restarting the nodes, `node_info.udt_cfg_infos` shows `['RUSD','tNGN']` on all three, and their peers reconnected.

### GATE: 2026-12-17 22:58–23:00:51 UTC: PASS (`packages/ckb/scripts/phase9-gate.ts` on beam)
- **buyer-test → hub:** `open_channel` funding 100,000.00 tNGN → ChannelReady at 22:59:20. Channel `0x1c49995d…7352`, outpoint `0x39b9d85a…752d00000000`.
- **hub → lender:** `open_channel` funding 100,000.00 tNGN → ChannelReady at 23:00:30. Channel `0x858e0c68…ca2f`, outpoint `0x066584b1…323e00000000`.
- **Invoice:** the lender's `new_invoice` for 500.00 tNGN uses `udt_type_script` = tNGN, `hash_algorithm` sha256 and `currency` Fibt; its payment_hash matches SHA256(preimage).
- **Payment:**
  - The first `send_payment` returned "no path found", because the new hub → lender channel had not been gossiped yet. The retry succeeded 20 s later.
  - **Success**, payment_hash `0x2b203f11434a679c11313e35287ab67d19fef38103bedcd89ad5ec5cbe93527b`, fee 0x32 (0.50 tNGN, the hub's 1000 ppm).
  - The buyer's `payment_preimage` hashes to the payment_hash, and the lender's invoice status is `Paid`.
  - The buyer's tNGN channel balance went from 100,000.00 to 99,499.50 tNGN.
- Output: `PHASE 9 GATE: PASS`.

### 9b: tNGN-priced agreements in the API (Maris: "Add tNGN to API"), 2026-12-17 23:10–23:24 UTC
**Changes**
- **API:** `POST /agreements` takes `currency: "CKB" | "tNGN"`, and so does MCP `titlo_create_agreement`. For tNGN agreements:
  - every `new_invoice` (chain and hold) and every keysend (return refund, rebate) carries `udt_type_script` = tNGN, with a 5 tNGN routing-fee cap;
  - the acceptance message and the agreement record name tNGN (`currency`, `udt_type_script`), and the verifier returns `currency`;
  - status, statement and export are labelled "tNGN (testnet)".
- **Title deposit:** an xUDT cell (tNGN amount, 240 CKB capacity) under titlo-lock. The lender is the tNGN issuer, so the mint works in xUDT owner mode. `buildRelease` keeps the deposit's type and data and adds the xUDT cell dep; titlo-lock is unchanged, because path (a) only checks locks and the fee.
- **Web:** the `money()`/`tngn()` formatters show agreement amounts in the agreement's currency.
  - **UNVERIFIED / not built:** paying a tNGN agreement from the browser node. Its channel holds CKB, so the pay page shows a Testnet notice and disables the buttons for tNGN agreements.

**e2e `services/api/scripts/e2e-tngn.ts` on beam: PASS (23:16:20–23:17:57 UTC)**
- **Agreement** `0xace80c99…aac5`: 4 × 500 tNGN, deposit 1,000 tNGN.
  - The acceptance text names tNGN.
  - Agreement tx [`0x52473ff5…00c6`](https://testnet.explorer.nervos.org/transaction/0x52473ff5f447c495f1256c73fe6d099b16a37451c1a2a24ddc8f8f065c7e00c6).
- **Title mint** [`0x2f9565d5…7c08`](https://testnet.explorer.nervos.org/transaction/0x2f9565d599664526f89871d7051de1a43c23aea81cd6856ca9a6a3448e6b7c08): the deposit output is a tNGN xUDT cell (1,000.00 tNGN in a 240 CKB cell) under titlo-lock.
- **Instalments:** 2 paid in tNGN via the hub. Payment `0x48954af5…f97c`; the buyer's tNGN channel went from 99,499.50 to 98,498.50. Status shows `currency` tNGN, total paid 2,000.00 tNGN including the deposit, and the receipt verifies at j=2.
- **Hold cancel:** the buyer's tNGN payment shows Failed and the balance is restored (98,498.50 → 98,498.50).
- **Rebate:** the lender's 10 tNGN rebate arrived by tNGN keysend (+10.00 tNGN).
- **Final instalment:** the last 2 links were paid in tNGN, and the title was released in [`0x345ec0fd…4f77`](https://testnet.explorer.nervos.org/transaction/0x345ec0fd9c38f57c0836dfb6135765590de738fbbe6b978ef4d3dc9031774f77).
  - The Spore is now owned by the buyer's lock.
  - The tNGN deposit output (type kept, 1,000.00 tNGN) is at the buyer's lock, and the indexer balance shows 1,000.00 tNGN.
  - Status: completed.

**Regression: Phase 3 `e2e-live.ts` after 9b: PASS (23:22–23:23:53 UTC)**
- The first run failed at "buyer balance up". The test helper picked the first ChannelReady channel to the hub, which is now the tNGN channel, so it never saw the CKB refund. This is a test bug, not an API bug.
- The helper now picks the CKB channel (no `funding_udt_type_script`). On rerun all checks pass, including the CKB keysend return refund and the tender.
- `docs/openapi.yaml` regenerated (30 operations).

---

## Product doc received (2026-12-17 ~23:30 UTC)

Maris pasted the full product description. It is saved as `docs/product.md` and is the source of truth for product details (build spec §3; this closes the "product doc link" open input).

### Provider change for AI (Phase 10): Fortytwo instead of Anthropic
- Maris decided "Use Fortytwo" (2026-12-17). This supersedes build spec §4.3 "LLM: Anthropic API via `ANTHROPIC_API_KEY`".
- Facts come from the public docs at docs.fortytwo.network, read 2026-12-17:
  - API: OpenAI Chat Completions compatible at `https://api.fortytwo.network/v1`, with `Authorization: Bearer $FORTYTWO_API_KEY`. Keys start `sk-ft-v1-`. Server-side only (no browser CORS).
  - Models: `qwen/qwen4-35b-a3b` and `deepseek/deepseek-v4.1-flash-1017`. `response_format` `json_schema` with `strict: true` is supported.
  - Limit: 30 requests/min at the starting tier.
  - Not documented: typical latency.
- The key goes in `/opt/titlo/secrets/api.env` as `FORTYTWO_API_KEY`. It was not present at 23:35 UTC.
- **UNVERIFIED:** output quality in Pidgin, Yoruba and Hausa. It will be checked when Phase 10 runs.

### Product doc vs build
**Done or consistent**
- Chain receipts, holds (settle, cancel, expiry), keysend rebates and tNGN token channels.
- Agreement, anchor, Protected, tender and return records; title Spore and deposit under titlo-lock with paths x_N, 2-of-2 and timelock; tNGN xUDT.
- MCP resources and prompts, webhooks and the error envelope.

**Fixed in 2b (below)**
- `titlo_get_status` now returns tendered, % complete and title released.
- The statement route is now Buyer/lender, as the doc's API table says. It was public.
- s.9 "paid or tendered" is now applied.

**Gaps still open (not built), for Maris to prioritise**
1. **Demo step 2, "Pay in naira":** the browser node pays in CKB only (Phase 9b). tNGN from the phone needs a tNGN channel for the browser node.
2. **Cooling-off window:** the doc wants holds by default for the first 7 days. The build makes a hold only when one is requested (`kind: "hold"`), so a return inside the window refunds only the days that were held.
3. **Deposit release on return:** the doc says the deposit releases on a return, both inside and after the window. The build releases the deposit only on x_N. The doc's own mechanism for an agreed return is titlo-lock path (b), lender + buyer signatures, which needs a JoyID co-sign. Not wired.
4. **Tender:** the doc says "buyer-signed". The build's tender record is signed by the lender's key on the buyer's authenticated request (buyer token, no buyer signature).
5. **Lender audit records:** the doc says "anchored on CKB". The build keeps `audit.jsonl` on the server.
6. **MCP tools:** 14 of 16. `titlo_check_contract` and `titlo_build_rights_pack` come with Phase 10.
7. **`GET /schemes/{id}/summary`:** Phase 12 (COULD).
8. **Public verifier page:** it does not yet show tendered and refunded totals or the s.6 statement. The doc's verifier section mentions both.
9. **`titlo_create_agreement`:** the doc's version returns the agreement cell, title Spore and deposit cell. The build writes the agreement cell when the buyer lock is known and mints title + deposit when the buyer accepts.

**Doc facts superseded by source**
- `final_expiry_delta` minimum: the doc says 16 h; Fiber v0.10.1 source gives 9,600,000 ms (Correction 1).
- Hash chain: the doc's x_N = H(seed) is satisfied by the build's x_N = SHA256(seed ‖ agreement_id) (build spec §6.1).

## Phase 2b: Hire-Purchase Act statements (MUST, completes Phase 2)
- **`packages/core/src/statements.ts`:** pure functions with integer arithmetic.
  - `s6Statement`: (a) amount paid with receipts; (b) instalments due and unpaid with due dates; (c) instalments to become payable with first and last due dates. The schedule is one a day from acceptance, and grace days shift it.
  - `s9Status`: paid or tendered against ½ or ⅗ of the HP price; the threshold amount rounds up; it also reports whether receipts alone reach the threshold.
  - `s92Refund`: deposit + instalments received − refunds already made. Tenders count toward protection but are not refunded.
  - **UNVERIFIED:** the s.6 heads (a)/(b)/(c) follow the s.6(1) wording as commonly cited. They have not been checked against the text of Cap H4, and the doc only says "signed statement of payments".
- **Tests:** vitest 42/42 (30 existing + 12 new). They cover below, at and above the threshold; tender counting; refunds; ⅗ with round-up; inconsistent terms rejected; s.9(2) excluding tenders; due/unpaid/future dates; grace; prepaid; completed; list caps.
- **API**
  - `GET /agreements/{id}/statement` is now buyer/lender only, signed by the lender's CKB key (`titlo-statement-v1:` + canonical JSON, `packages/ckb/src/statement.ts`).
  - New public route `POST /statements/verify` checks the signature and that the signer is the lender recorded for the agreement.
  - Status gains `tendered`, `paid_or_tendered`, `percent_complete`, `protected_by_receipts` and `title_released`. `protected` follows s.9 (paid or tendered). The on-chain Protected cell is still written only when receipts alone reach the threshold, so it stays re-checkable from the chain.
  - MCP `titlo_get_statement` is now buyer or lender and forwards the token, and so does the statement resource.
  - OpenAPI regenerated (31 operations). `docs/api.md` and `docs/mcp.md` updated.
- **Live check on beam, 2026-12-17 ~23:45 UTC**, agreement `0xd0b12a5b…f390` (Phase 3 e2e: 3 units paid, 1 returned and refunded, 1 tendered):
  - s.6 (a) paid 4.0 CKB = deposit 2 + instalments 3 − refund 1. (b) nothing due (prepaid). (c) 7 instalments, 7 CKB, due 2026-12-20 → 2026-12-26.
  - s.9: paid or tendered 5.0 of the 6.0 threshold (41.66 %), not reached.
  - s.9(2): 4.0 CKB.
  - `POST /statements/verify`: genuine → `{"ok":true}`; s9_2 tampered → `{"ok":false,"reason":"signature does not verify"}`.
  - REST without a token → 401, lender key → 200, wrong token → 401.
  - MCP `titlo_get_statement`: no token → refused `not_authorised`; agent lender key → signed statement.
  - **Behaviour change from Phase 7:** the statement was public then.

## Demo gaps 1–3 (Maris: "Start demo gaps"), 2026-12-18 00:00–00:40 UTC

### Gap 2: cooling-off window (docs/product.md "Payment modes and refunds")
- **Setting:** agreements take `cooling_off_days` (0–7, default 7, decimals allowed for demos). The window runs from acceptance, or from creation if the agreement isn't accepted yet.
- **Holds:**
  - Inside the window, every `POST /invoices` returns a cooling-off **hold**, with expiry and deadline at window end + 12 h and `final_expiry_delta` = time to deadline + 12 h. The cap is 14 d − 1 d, so the route stays under Fiber's 14-day `tlc_expiry_limit` default (`MAX_PAYMENT_TLC_EXPIRY_LIMIT`, fiber/config.rs L58; README L803).
  - Cooling-off holds **stack**: the next one is planned from `last + held units`. They are always settled together in chain order, or all cancelled together. Settling a later link settles the earlier ones first, and cancelling one cancels every later one. Otherwise a later preimage would reveal a refunded link.
- **Day passes:** each received cooling-off hold gets a lender-signed day pass (at most 7 days each; the `verifyDayPass` limit was raised from 3 to 7) via `GET /agreements/{id}/passes`, so the asset runs while the money is held.
- **Window end:** the tracker settles the held days automatically.
- **Return in the window:** `POST /returns` cancels all holds, so all the money comes back.
- **Return after the window:** the default refund is units paid − days used (fair use), unless `refund_units` is given.
- **A return ends the agreement:** no new invoices, and no title mint or release.
- **Existing tests:** e2e-live, e2e-title and e2e-tngn now pass `cooling_off_days: 0`, so their semantics are unchanged.

### Gap 3: deposit release on return (titlo-lock path b, lender + buyer)
- **Building the tx:** `GET /agreements/{id}/return/release`.
  - The lender first funds 100 CKB to the buyer's lock (a JoyID account usually holds no cells) and reserves a 250 CKB lender cell, marked with data "titlo-return" so ordinary capacity collection never spends it.
  - It then builds `buildCoRelease`: inputs are the Spore, the deposit, the lender cell and the buyer cell. The deposit goes to the buyer and the title Spore goes back to the lender (cobuild transfer action); the buyer cell returns to the buyer. The witness is 0x01, and the lender's witness is prepared.
  - A fingerprint of inputs, outputs and data is stored.
- **Submitting:** `POST /agreements/{id}/return/release {tx}` checks the fingerprint, has the lender sign last (`signOnlyTransaction`) and broadcasts.
- **Signing order:** the lender's placeholder is prepared first, then the buyer signs (JoyID adds its own cell deps), then the lender signs. So no signature is invalidated.

### Gap 1: tNGN from the phone
- **Browser node:** it whitelists tNGN (`ckb.udt_whitelist` entry appended to the fiber-js default config; the default config was checked in the browser pane and already holds a `udt_whitelist` list).
- **Funding:** for tNGN agreements, `node-funding` also mints max(1.1 × HP price, 1,500 tNGN) to the node in the same tx (the lender is the issuer). The pay page opens a tNGN channel (`funding_udt_type_script`) and pays over it.
- **Bug fixed (latent since Phase 9):** `/hub` took its hop hint from the *first* ready hub→lender channel, which could be the tNGN channel, so CKB payments from the phone could have got a wrong hint. It now returns `hop_hints` (CKB channel `0x68374965…`) and `hop_hints_tngn` (tNGN channel `0x066584b1…`), checked live.
- **Pay page**
  - Cooling-off banner; held payments get a day pass, then the receipt when settled (polled from the browser node's `get_payment`), or they drop out when cancelled.
  - "Return product" card, and "Release my deposit with JoyID" (`JoyId.CkbSigner.signTransaction`, then POST). It refuses if the connected JoyID account isn't the one that signed the agreement.
  - Badges show "tNGN (testnet)" for tNGN agreements.

### e2e `services/api/scripts/e2e-cooling.ts` on beam: PASS (2026-12-18 00:22–00:27:54 UTC)
- **First run (00:14):** it failed at the return with "units must be a positive integer". The pre-check priced a refund of 0 units; it failed before any side effect.
  - Fixed: the check only runs when refund_units > 0.
  - The stuck test agreement `0xd340cf1d…` was cleaned up by a lender cancel of day 1, which cascaded to its day-4 hold (holds pending → []).
- **A, solar, 7-day window, returned:** agreement `0xd01dc8b5…ac0f`.
  - Accepted; title minted [`0x634bf3c6…2cbe`](https://testnet.explorer.nervos.org/transaction/0x634bf3c61d20d4c4c11a957eadd9a9cf7c24bf465ff22726fddd518f02662cbe).
  - Paid 1 day then 3 days: both are holds and they stack (links 1 and 4); units_paid 0; two lender-signed day passes (1 + 3 days) verify.
  - Return (faulty_product): both payments Failed and the buyer's channel balance is restored exactly (87196400000 → 87196400000). A further invoice is refused ("returned").
  - The release tx was built with the buyer cell funded in [`0x0c5d97cc…d69b`](https://testnet.explorer.nervos.org/transaction/0x0c5d97cc58344d5b77898485d1a9cc676f9bc428d343adb24f0452d61256d69b). A buyer-modified tx (deposit −1 CKB) is refused ("changed").
  - Buyer-signed (test secp key standing in for JoyID), lender-signed and sent: [`0xaf8bbdb0…22a9`](https://testnet.explorer.nervos.org/transaction/0xaf8bbdb065b741652842196e50cc847af4914cb099c62a4e57445d86d98822a9). The 160 CKB deposit is at the buyer's lock and the title Spore is at the lender's lock.
- **B, ~3.6 min window, kept:** two held payments (1 + 2 days). At the window end the tracker settled both in order; the buyer's `get_payment` shows Success with the preimages, j=3 verifies, and the next invoice is `normal`.
- **Regression:** Phase 3 `e2e-live.ts` PASS 00:28–00:29:16 UTC (keysend return refund, limit_exceeded, tender).

### Not verified here (Maris's phone run)
- The browser tNGN channel and payment.
- The held-payment UI.
- JoyID signing of the co-release tx. In particular, whether JoyID's popup accepts a tx carrying the Spore cobuild witness. **UNVERIFIED.**
- I did not drive the buyer flow in the browser pane: it needs the buyer link token on the hosted (non-test-labelled) host, plus Maris's passkey.
- Demo agreements for that run (links in `/opt/titlo/data/demo-links-tngn.txt`, mode 600):
  - bike: tNGN, 3,500 tNGN/day, no cooling-off, `0xb5268fa0…`;
  - solar: tNGN, 500 tNGN/day, 7-day cooling-off, `0x90c07f37…`.
  - Two earlier attempts were created without saving their tokens (a script quoting error); they are unaccepted and unused.

---

## Security review from Maris (2026-12-18 ~00:45 UTC): feature freeze, corrections first

Maris approved the product direction and asked for 12 corrections before any new feature. **No new features until they are done.**

### Audit of the current build against the review (before changes)
- **pt 1: exploitable.**
  - An invoice for k units uses `payment_hash = x_(last+k−1)`, which is itself a chain link (x_{i−1} = SHA256(x_i), the same function Fiber uses for payment hashes).
  - Any unpaid invoice with k ≥ 2 therefore publishes a link that proves last+k−1 units paid. The verifier, the bike simulator and titlo-lock (which needs only x_N) would all accept it.
  - A cancelled k≥2 normal invoice also leaks.
- **pt 8: exposed.**
  - `GET /agreements/{id}` (public) returns `receipts` and `invoices`. `GET /agreements/{id}/receipts` (public) and the MCP `titlo://agreement/{id}/receipts` resource return every receipt link.
  - So anyone can read a buyer's receipts, and, combined with the simulator accepting raw links, could unlock a device.
- **pt 3:** holds use the next chain hash, so their payment hash is a chain link.
- **pt 2:**
  - Units are credited at settlement and a link unlocks the device directly.
  - A keysend refund after settlement (return after the window) reduces money totals, but `units_paid` (chain.last) and the buyer's link stay credited.
- **pt 4:** titlo-lock path (a) checks x_N, all outputs → buyer lock and the fee cap. It does not check that the title Spore's identity (type) and the deposit's type and data are preserved one-to-one.
- **pt 5:**
  - The code already uses 9,600,000 ms = 160 min (Correction 1). `docs/product.md` and build spec §4.1 still say 16 h.
  - The API exposes one `holdDeadline`, without separating invoice expiry, TLC expiry, cancellation and confirmed recovery.
- **pt 6:** after the window, the UI says the lender "refunds" days paid minus days used. Nothing guarantees that: no collateral, only a lender keysend.
- **pt 9:** the statement and UI state thresholds (½, ⅗ for vehicles), "court order required", s.6 heads and s.84 as fact. The statute text is not in the repo (UNVERIFIED).
- **pt 10:** one engine already serves all sectors. Only the threshold (car) and the simulator art differ.

### Plan (in this order)
1. **pt 8:**
   - Public agreement view = terms + status + on-chain refs only.
   - Receipts and invoices for buyer/lender only, MCP receipts resource included.
   - Sharing stays buyer-initiated (consent).
   - Verification in the browser (`/verify` already runs locally).
2. **pt 1:**
   - Domain-separated chain `x_{i−1} = SHA256("TITLO/chain/v2" ‖ x_i)`, with x_N = SHA256("TITLO/seed/v2" ‖ seed ‖ agreement_id) and anchor = SHA256("TITLO/anchor/v2" ‖ x_j ‖ salt).
   - Normal invoices: preimage x_j, payment_hash = SHA256(x_j). That is Fiber's plain hash and not a chain link, so an unpaid invoice's hash advances nothing.
   - Same function in core, verifier, controller and the Rust titlo-lock (new code cell).
   - Test: the public hash of every unpaid invoice fails verification at every j.
3. **pt 3:**
   - All conditional (hold and cooling-off) invoices use independent random payment hashes.
   - The chain link is delivered by the lender only after the invoice is Paid (verified settlement), via the buyer-only receipts route.
4. **pt 2:** three separate records.
   - **Payment receipts:** preimages or settlement proofs.
   - **Reconciled ownership ledger:** units credited − units refunded, from which the API's progress and Protected come.
   - **Signed device-access credentials:** lender-signed, issued only from the reconciled ledger. The controller accepts only signed credentials, not raw links.
5. **pt 4:**
   - titlo-lock path (a): each titlo-lock input needs a matching output to the buyer lock with the same type script (Spore identity, xUDT type) and the same data, with capacity ≥ input − fee cap.
   - Debugger tests: output substitution (other Spore, changed xUDT amount, missing deposit, outputs to the lender), premature release (x_{N−1}, unpaid-invoice hash, wrong domain) and path (c) before the timeout.
   - Redeploy, then a live gate.
   - Wording: "a Spore is evidence, not a registered vehicle title".
6. **pts 5, 6, 9, 10, 11:**
   - Fix the 160-minute minimum everywhere, and expose invoice expiry / TLC expiry / cancelled / buyer-confirmed refund separately.
   - Refunds after settlement are "lender-initiated, not guaranteed".
   - Legal: statements become drafts; thresholds, tender and s.84 are labelled as requiring counsel/statute check.
   - `docs/status.md`: an exact implemented / tested / simulated / roadmap table.
7. **pt 7:** test the browser node, JoyID external funding and recovery separately (Maris's phone). The native three-node path is the fallback for the demo.
8. **pt 12:** priorities: live payment e2e, secure proof, conditional cancellation, CKB verification, and AI contract analysis (needs the Fortytwo key).
- **Breaking change:** agreements created before v2 keep the old chain and are marked legacy. All demo agreements are recreated after v2.

### Security review: implementation (2026-12-18 ~00:50–02:00 UTC)

**pt 1: domain-separated hashing, the same everywhere**
- `packages/core/src/chain.ts`:
  - x_N = SHA256("TITLO/seed/v2" ‖ seed ‖ id);
  - x_{i−1} = SHA256("TITLO/chain/v2" ‖ x_i).
- **Invoices:** a normal invoice uses preimage x_j and payment_hash = SHA256(x_j). That is Fiber's plain hash, so it is never a chain link.
- **Planner (v2):** burnt slots are identified by preimage index.
- **Anchors (`packages/ckb/src/verify.ts`):** commitment = SHA256("TITLO/anchor/v2" ‖ x_j ‖ salt).
- **Versioning:** the agreement record carries `chain_version: 2`. The verifier, the API `/verify`, the title release and the titlo-lock v2 Rust script all use the same tagged step.
- **Legacy:** agreements created before the review keep v1 (`chainVersion` absent) and the v1 lock.

**pt 2: three separate records**
- **Payment receipts:** `ReceiptRec`, with `paymentPreimage`.
- **Reconciled ownership ledger:** credits are settled receipts, debits are refunds of settled units (`RefundRec.units`). `reconcile()` lives in `packages/core/src/ledger.ts`. Status reports `units_paid`, `units_refunded` and `units_credited`; Protected, the statement units and title release use the ledger.
- **Device credentials:** `packages/ckb/src/credential.ts`, a lender-signed `titlo-access-v1` credential with a strictly increasing `seq`.
  - Issued only after the lender node reports `Paid` and the ledger is updated, and reissued (access ends now) on a refunded return.
  - The bike simulator now accepts **only** signed credentials (and day passes). Raw receipts no longer unlock it.

**pt 3: conditional invoices use independent random hashes**
- Every hold, cooling-off or lender-held, uses a fresh 32-byte random preimage, stored encrypted like the seed. Its hash is unrelated to the chain, so cancelling it burns no chain slot.
- The chain link for a hold is credited (`applyCredit`) only after verified settlement, and reaches the buyer privately (`GET /receipts`, buyer-only).

**pt 4: titlo-lock v2** (`contracts/titlo-lock/src/main.rs`)
- Path (a) checks the tagged chain.
- For each guarded input i, output i must exist, be locked by buyer_lock_hash, and keep the same type hash (Spore id / xUDT type) and the same data (Spore content / xUDT amount), with capacity ≥ input − 1 CKB. All outputs go to the buyer, plus the aggregate fee cap.
- Paths (b) and (c) are unchanged.
- **ckb-debugger (`packages/ckb/scripts/lock-debugger-test.ts`): 28/28 PASS**, including:
  - premature release: x_{N−1}; plain SHA256(x_N), i.e. the final invoice's public payment hash; a v1 chain top; random x; b by lender alone or buyer alone; c with since below the timeout or 0;
  - substitution: another Spore id, changed Spore content, deposit amount cut, deposit type stripped, outputs swapped, deposit output missing;
  - destination: title to a thief, everything to the lender, an extra output to a thief;
  - deposit capacity burnt.
- Cycles: 157.5K for a 2-cell release at N=30; 1.3M at N=365; 7.2M at N=2000.
- **Deployed on testnet:** code cell [`0x949ede12…453a`](https://testnet.explorer.nervos.org/transaction/0x949ede12d50c7e90d6843388db931e9f54a64625c252619906e4876b72cc453a), code_hash (data2) `0xf702913b59a131b7aba713b8223c6c8316398628eebad82037c6624cbaf3f827`, binary sha256 `c9cb2437…6098`.

**pt 8: privacy**
- `GET /agreements/{id}` without a buyer or lender token returns only terms, progress and on-chain refs (`view: "public"`).
- `/receipts` and the MCP receipts resource need a token.
- The pay page checks the buyer's receipt against x0 locally in the phone.

**pts 5, 6, 9, 10, 11 (documentation)**
- `docs/status.md`: an exact implemented / tested / simulated / roadmap table, plus the corrected claims (160-minute minimum, and the four separate expiry/cancel/recovery notions).
- Refunds after settlement are lender-initiated and not guaranteed. The Spore is evidence, not a registered title.
- Legal figures are unverified against the statute. The statement notes say it is not a statutory notice, and tenders are the buyer's declarations.
- One engine serves all sectors.
- Also updated: build spec §4.1 (160 min), the `docs/product.md` corrections preface, and the UI wording (contract screen, return card, title card).

**Tests**
- Core vitest **52/52**: new `chain-v2.test.ts`, which checks the unpaid hash at every index and in every advance, v2 vectors, the planner, the ledger and access. The old tests are pinned to v1.
- packages/ckb vitest **13/13**: v1/v2 anchor vectors, and credential tamper, wrong lender, wrong agreement and inconsistent flag cases.

**Live: `services/api/scripts/e2e-live.ts` on beam: PASS (2026-12-18 00:54:08–00:55:52 UTC)**, agreement `0x93ffb4b8…9888` (chain v2)
```
PASS unpaid invoice's payment hash verifies at no index (0..N) and credits nothing payment_hash=0xfd6c430e…73a1
PASS 3 units paid via Fiber, API status units_paid=3 buyer_preimage=0xeaf9222d…a1b3
PASS buyer's preimage verifies against x0 as j=3; tampered index j=2 rejected
PASS payment hash = SHA256(preimage) and is not itself a chain link
PASS public agreement view has no receipts/invoices/refunds; receipts route needs a token
PASS lender-signed access credential issued after settlement: 3 units credited seq=1
PASS hold uses an independent random payment hash (verifies at no index)
PASS new invoice blocked while hold pending (hold_pending)
PASS hold cancelled via API -> buyer payment Failed and balance restored (InvoiceCancelled) 86395500000 -> 86395500000
PASS cancelled random-hash hold burns no chain slot: min_units_next_invoice=1, credited still 3
PASS received (unsettled) hold credits nothing
PASS settled hold: 4 credited; payer preimage is random (not a link); link 4 delivered privately and verifies; new credential seq
PASS return processed: keysend refund reached buyer refund_payment_hash=0xb055d0d3…c5d6 amount=100000000
PASS refund larger than paid is refused (limit_exceeded)
PASS after the 1-unit refund: ledger paid 4, refunded 1, credited 3; new signed credential ends access now
PASS tender recorded and readable
E2E RESULT: PASS
```

**Live title / cooling-off re-runs: BLOCKED (00:56 UTC), not failed on logic**
- `e2e-title.ts` and `e2e-cooling.ts` stopped at `POST /accept` with a 500. The API log shows `Insufficient CKB, need 1469.0259946 extra CKB` when writing the agreement record cell.
- The lender wallet `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqwjasp9fqxhm57nccx2528632vg35cpdpqf3dvcq` has **150.97 testnet CKB** left. The titlo-lock v2 code cell (34 KB, ≈345 CKB) and tonight's title mints and funding used it.
- These runs need a faucet top-up, which is Maris's action (faucet.nervos.org). Pending:
  - the **live** v2 titlo-lock release (path a with x_N on chain);
  - the cooling-off re-run with random-hash holds.
- Deployed: `GET /agreements/0x93ffb4b8…9888` without a token returns `view: "public"`, with no receipts, invoices, refunds, tenders or buyer node key; `chainVersion: 2`.

**Unblocked (Maris topped up the lender wallet: 100,150.97 testnet CKB, 01:06 UTC)**

`e2e-title.ts` **PASS, 01:06:46–01:08:47 UTC**: the first live release with titlo-lock v2. Agreement `0x909ec15f…657b` (chain v2).
- Agreement tx [`0x2c623a0b…404e`](https://testnet.explorer.nervos.org/transaction/0x2c623a0be8a0ea6d1e562df5d8b4752d45622d4734ef14377ce5513a514f404e).
- Title Spore `0xd821d45b…77f4` minted under titlo-lock v2 in [`0x9a08f856…23ae`](https://testnet.explorer.nervos.org/transaction/0x9a08f856d60728e4d3df169d2b5f2a7e583bedad2b3fe8dd7e7d73db5dd523ae), deposit 160 CKB.
  - `GET /onchain` confirms `lock_code_hash 0xf702913b…f827`, code tx `0x949ede12…453a`.
- A wrong receipt was refused, and a release before completion was refused.
- 2 instalments paid, then the path (a) release [`0x1f57b0d9…01ee`](https://testnet.explorer.nervos.org/transaction/0x1f57b0d9ea345e05ece2043903527fb8793ab7c8f2cb9a20cabe2815a33a01ee): the Spore is at the buyer's lock; outputs 542 + 159.999 CKB, all to the buyer.

`e2e-cooling.ts` **PASS, 01:08:47–01:14:47 UTC**, with random-hash holds.
- **A:** agreement `0x189fc974…e4c7`, title [`0x5353dc45…e343`](https://testnet.explorer.nervos.org/transaction/0x5353dc45640c3aba1175f1cd4c2a5c23741ebf2a9d01c25ed45a9d03b4bbe343).
  - Holds stack; two day passes verify.
  - The return cancels every hold and the balance comes back exactly (86195200000 → 86195200000). No invoices after the return.
  - Buyer cell funded in [`0x833a9e57…8717`](https://testnet.explorer.nervos.org/transaction/0x833a9e5713bda493853eb602534fc15920c622207de024034da3134a37cc8717). A modified release tx is refused.
  - Co-signed path (b) [`0xecbf4fad…f9c4`](https://testnet.explorer.nervos.org/transaction/0xecbf4fade4c38d26aaeca6e270f1796e2118ea2ed8c5f042ce7e818210e8f9c4): 160 CKB deposit to the buyer, Spore back to the lender.
- **B:** window-end auto-settle in order.
  - The credited link 3 verifies; the random hold preimage does not; the credential credits 3.
  - Normal invoices resume after the window.

**Demo agreements recreated on chain v2** (links in `/opt/titlo/data/demo-links-tngn.txt`, mode 600):
- bike: tNGN, no cooling-off, `0x5644a76b…`;
- solar: tNGN, 7-day cooling-off, `0x5cf245bb…`.
- The earlier links (v1) are not to be demoed.

## "Try the demo" button (Maris approved it as an exception to the freeze), 2026-12-18 ~07:12–07:30 UTC
- **What:** the home page button calls `POST /api/v1/demo/agreements` (public) and opens a fresh agreement: bike, 7 x 100 tNGN + 100 deposit, no cooling-off. The buyer key goes to localStorage, never into the URL. A returning visitor sees "Continue my demo".
- **Limits (`services/api/src/demo.ts`):** 20 per UTC day, 5 per network address (in memory only, addresses are not stored), and a wallet floor of 20,000 CKB after reserving 5,500 CKB per open demo. Unaccepted demos expire after 24 h; 2 tenders per demo; node funding only after acceptance.
- **Small prices on purpose:** the hub can route about 97,500 tNGN to the lender. Full runs at 3,500 tNGN a day would use that up in under three visits.
- **Bug fixed (older than the button):** buyer actions checked "already done?" before slow steps, so parallel requests could be funded or refunded twice. All state-changing buyer routes now run one at a time per agreement (`KeyedLock`), and node funding is recorded as soon as it is sent.
- Encrypted hold preimages are no longer included in the buyer/lender agreement view. `docs/openapi.yaml` now marks `/receipts` as buyer-only and lists `/credential`.
- **Offline:** `demo-limits-test.ts` 12/12 PASS, `demo-route-test.ts` 7/7 PASS.
- **Live `e2e-demo.ts`: PASS (07:18:06–07:22:48 UTC)**, agreement `0x5d03fe76…6e24`:
  - 2 parallel accepts → 201, 400; 3 parallel fundings → one tx `0x359d2172…9830`; tenders 201, 201, 422;
  - 3 days paid → Protected by receipts, credential verifies; 7 days paid → title + deposit to the buyer, `0xafd3643e…1ff5`.
- **Measured cost:** 94,265.97 → 89,107.97 = 5,158 CKB for that run, 2 tenders included. The first reserve estimate (4,000) was too low; raised to 5,500.
- **Browser pane (375x812):** button → agreement page, no key in the URL, JoyID button enabled, "Continue my demo" on return. Not tested: JoyID and payment on a phone.

## Corrections v2 list ("Start the list"), 2026-12-18
**Built:** masked invoices (C14), signed and linked receipt log (C13), AI contract auditor, lender screen, OpenPAYGO solar device, refused-payment wording, moving-bike rule (C15), Protected from receipts only.

**Corrections**
- C1: the code keeps tags `TITLO/seed/v2` and `TITLO/chain/v2` with the agreement id in the seed step (Maris approved). It stops the same leak.
- C9: motorbikes now use 3/5, like cars. They used 1/2 until 11:52 UTC; agreements made before then keep 1/2 on CKB.
- `openpaygo` 0.0.8: the decoder needs `usedCounts: [0]` at the start, unlike its README. The README's example token does not decode; the package's `sample_tokens.json` vectors do (18/18).
- Arrears no longer count days whose payment is held in the cooling-off window.

**Offline (seen passing):** core 58/58, ckb 18/18, `invoice-log-test` 13/13, `paygo-test` 9/9, `demo-limits-test` 12/12, `demo-route-test` (with the 1/2 and 3/5 cases), `contract-audit-live` 23/23 (real AI calls).

**Local browser check (375x812, stand-in Fiber node):** `/check`, `/lender` (collect, create), `/sim/solar` (code accepted, replay refused), signed log checked on the pay page.

**Deployed ~11:51 UTC.** Live checks:
- `/check` on the public site: total 2,203,000 against 2,074,000 stated, 129,000 missing.
- Public MCP: 15 tools; `titlo_check_contract` gives the same result.
- `e2e-live.ts` PASS 11:52:34-11:53:52, agreement `0xad0a72e6...c026`, 3-unit payment hash `0xd242f03e...baab`: a second 3-unit invoice replaced the unpaid one, the raw preimage was rejected as a link, the unmasked one verified, and the receipt log verified.

**Outage 11:17-11:42 UTC:** the VPS ran out of memory (no swap). The kernel killed another project's job, `prism-validate` (about 2 GB, no memory limit, runs hourly at about :21). Titlo's services did not restart. Titlo's units now have `OOMScoreAdjust=-600`, so the kernel prefers to kill something else. That does not prevent another freeze.

## Matching the description ("i want it matching the description perfectly"), 2026-12-18

**Built:** rights pack in 4 languages, read aloud, AI wording with checked numbers, disputes on CKB, grace decided by the lender, expiring share links, asset page, someone else pays, simulated payment agent, union totals, investor check page, each demo's own lender view, encrypted backup and restore, held payments after the cooling-off window, repeat-safe writes, weekly anchors, daily audit-log anchor, cached Fiber node file, public guides at `/docs`, 16th MCP tool.

**Corrections**
- The signed statement counted refused payment attempts toward the s.9 threshold. It now counts receipts only (C9).
- `pnpm` `@types/qrcode` could not be fetched (DNS error), so `apps/web/types/qrcode.d.ts` declares the one function used.

**Offline (seen passing):** `features-test` 33/33, `demo-route-test` 10/10, `demo-limits-test` 12/12, `invoice-log-test` 13/13, `paygo-test` 9/9, core 58/58, ckb 18/18, `backup-test` 6/6, `tools-test` 9/9 (MCP over HTTP against a local API), production web build.

**Local browser (375x812, stand-in Fiber node, CKB writes and AI):** home to demo, `/pay`, `/agent`, `/p/<id>`, help page (Pidgin pack, dispute, share link), `/shared`, grace request, lender approval, bike unlocked by the pass, `/union`, `/verify`, `/docs`, `/investor` (bad file, unknown transaction).

**Live tests still running at 12:07 UTC when the server stopped answering:** `e2e-tngn` (hold cancel seen passing), `e2e-title` PASS, `e2e-cooling` part A PASS. `e2e-chain` result not seen.

**Second outage, about 12:12-12:41 UTC. Cause found in the logs:** the 11:17 memory crash made `systemd-networkd` mark the network card as failed at 11:24:56, so its address was not renewed and ran out about an hour later. Memory and CPU were fine. The reboot at 12:41 fixed it. Prism was stopped again afterwards.

**Deployed 12:44 UTC. Live, seen passing:**
- `e2e-features.ts` PASS 12:44:59-12:47:23, agreement `0xb310e99f...5fa5e2`: agent payment, held day given back, grace, the same rebate twice at once paid once, Protected record `0x963970f9...aede`, rights pack in 4 languages, dispute record `0x44526fe8...9d0e`, share and withdraw, real AI replies in 4 languages.
- `e2e-cooling` PASS. `e2e-tngn` PASS (13:10). `e2e-chain` PASS (13:20:46). `e2e-live` PASS (13:22:20).
- Two old test scripts were wrong, not the product: `e2e-tngn` still expected a cancelled hold to burn a day, and `e2e-chain` did not switch off the default cooling-off.

## Own-wallet channel funding and money recovery, 2026-12-18 ("build it")

**Plan:** fund the channel from the buyer's wallet with `open_channel_with_external_funding`; recover an old channel's money after a restore. Gate: both on testnet with a browser node.

**Facts checked in source**
- `docs/external-funding.md`, `open_channel_with_external_funding`, `submit_signed_funding_tx`, `shutdown_channel` (rpc README, v0.10.1).
- Channel keys come from random data, not from the node key (`generate_channel_seed`), so a backup must hold them. Only the settlement key is saved: it can claim the buyer's side and cannot publish a state. It is found by checking Fiber's own derivation (`InMemorySigner::generate_from_seed`).
- Claim rules: `fiber-scripts` `contracts/commitment-lock/src/main.rs` on `main` matches the 57 and 58 byte args that v0.10.1 writes. The commit named in `tests/deploy/contracts/README.md` is an older layout.
- For a tNGN channel, the side that settles first (the hub) takes the spare CKB.

**Bugs the browser run found (all were on the public site)**
- The browser node could not start: "Tag not resolved for Boolean value" when writing its settings. Fixed, `node-config-test.mjs`.
- The page said "ready" while the channel was still `AwaitingChannelReady`, so the first payment failed. Fixed.
- JoyID's popup cannot open from the isolated payment page, so "Release my deposit" moved to the signing tab.

**Live, in the browser pane (local web app, live API and hub, a throwaway key in place of JoyID)**
- Agreement `0x20be7038...375a`: wallet-funded channel, funding tx `0x7fe70931c8b8ce836cfe9590b5b83902ab91d16bddc444b122ee7acd26ea37f7`; 3 days paid in tNGN; backup saved; keys and database deleted; restored; hub asked to close, close tx `0x68962d74b2850d75132ff3cb0abf09cee279d64b7b7cdc3b5234be4ef1c23890`. The claim opens after one epoch (about 4 hours), about 17:10 UTC.
- Agreement `0x3cff0b0f...70a3`, with the restored key: ordinary channel, 1 day paid, channel closed by agreement (2,399.90 tNGN back in about 40 s), reopened with that, 1 more day paid, product returned, deposit released `0x82d25677bedaf6d80bf4e88dd518aacc9adee86ab979613ba0ee3df1a70eaeee`.

**Offline:** ckb vitest 21/21, `backup-test` 7/7, `features-test` PASS.

**Deployed 13:25 UTC**, then the API alone at about 13:30. The same build, run on the PC, started its browser node and reached the live hub (13:32).
- Public pages answer 200; `/a/<id>/pay` is isolated and `/sign` is not, as intended. The files served are identical to the local build (same build id and hash).
- **Found while checking:** the demo button refused visitors ("the testnet wallet needs a top-up") with 43,497 CKB free. It reserved the full 6,000 CKB for an accepted demo whose cells were already paid for. It now reserves half for those. `demo-limits-test` and `demo-route-test` pass.
- With the 20,000 CKB margin there is room for **one** more demo until the lender wallet is topped up (faucet, Maris).

## Corrections C19 to C33 ("full description", new prompt and v4 description), 2026-12-18

**Plan:** check C19 to C33 against the code, build what is missing, test on testnet, deploy. Gate: lock v3 on testnet on both release paths; live tests pass on the deployed version.

**titlo-lock v3 (C29), code cell tx `0xe19accc3bf852102e8a32f053b70a0e3704902e22c183d1f3d4e644d27dc1ab3`, code hash `0xfe21ddd7ac9314e6d7c56d8dd656a50d5a2f0c8925dd23a2ba856122138378a1`**
- ckb-debugger: 49/49. Cycles: 187,320 (30 days), 1.64M (365), 6.40M (1,460).
- Testnet, lender signs: release `0x678300ccab3c9e25f32183ecc2c5e8271a780b574277ef22d72e511e9fa4e9d6`. CKB refused an early receipt (12), outputs to the lender (13), and the final receipt without the lender's signature (14).
- Testnet, lender silent: started by the buyer `0x8af5229ebcab3b049cd8cd01d58a6646fc897b13da8f367f8d0d2f0ca294e70a`; blocked by a published record of 2 of 3 days `0x2f63dbf937eec37d562a1efec7bd52424d8e14b5e8fb84027ebc0cfe003546f1`; finished with no signature after the window `0x922200c406e314305a0a118affe75c32a9a8aa2c4d1936b44a247969f8fd4938`. CKB refused a challenge admitting all days (23) and a finish before the window ended (`Immature`).
- The lender can no longer take a title back alone. Titles created earlier keep their old lock.
- **Limit:** a challenge is the lender's own signed statement. It cannot be false without leaving public, signed evidence, but the script cannot tell whether it is true.

**Corrections**
- C29 says 14 days for the window. We use 60 blocks on testnet (about 10 minutes) so that it can be shown.
- C1's tag stays `TITLO/chain/v2` (approved earlier).
- `parse_invoice` in v0.10.1 already refuses an invoice whose signature does not match its payee key, so the app adds the comparison with the key on CKB.
- The public `/onchain` route returned the salts of progress anchors. A salt alone reveals no receipt, but it is private now.

**Numbers used (C20):** a hold is decided within 24 h at most; the payment itself lasts 72 h; Fiber's force-close margin is 160 min.

**Not built (C19, C21, C25):** a separate watchtower for browser nodes, and access tokens on the Fiber RPC (the token tool from Fiber's guide did not finish building: the development PC's disk was full). The RPC listens on 127.0.0.1 only. Browser nodes use Fiber's built-in watchtower, which works only while the page is open.

**Deployed 14:12 UTC, tested live on the deployed version:**
- `pitch-demos.ts` PASS 14:16:13, agreement `0xdfa8d305a5ea2564cffff6323b091458ee79babab548ad6c24dbbc7a774d2b5a`: an unpaid invoice proves nothing at 31 positions; an expired invoice is refused ("invoice is expired") and retried with a new hash; 5 held payments cancelled with the exact balance back; a swapped invoice with the same words and amount refused ("it pays someone other than your lender").
- `e2e-tngn` PASS 14:15:48, first product title on lock v3, release `0x2042682f9d1c46c413cd3f0c3699ed7aa84e17c966f2e3dc51f2678bb842dc2f`, about 30 s after the last payment.

**Measured (14:16 UTC, testnet, 100 ms polling):**
| What | Median | Range | Runs |
|---|---|---|---|
| Payment buyer to hub to lender, sent to receipt in hand | 215 ms | 213 to 321 ms | 10 |
| Cancelling a held payment to the exact balance back on the payer's node | 221 ms | 220 to 222 ms | 5 |
| Checking a receipt against CKB testnet | 156 ms | 155 to 166 ms | 5 |

All three Fiber nodes run on one server, so these times leave out real network distance. A phone will be slower.

**More live tests on the deployed version:** `e2e-live` PASS 14:18:47. `e2e-title` PASS 14:22:52 (lock v3, completion authorisation). `e2e-features` PASS 14:22:34. `e2e-chain` PASS 14:24:26: the Protected record on CKB holds neither the receipt nor the salt, and cannot be tied to a receipt without the salt.

**Browser run** (local web app, live API and hub, a throwaway key in place of JoyID), agreement `0x7f0acfd4d143218363dcea2ea7c7062baf8352e59dc305cbeb385f5b58511fe6`:
- The safety test made a swapped invoice in the in-page node. Refused: "it pays someone other than your lender". Genuine payments of 3, 3 and 1 days passed the same check.
- After day 7 the bike unlocked for good through the completion authorisation.
- `TITLO_SILENT_AGREEMENTS` made the lender silent for this agreement only. The buyer's button appeared after 3 minutes, moved 300 testnet CKB from the payment key for the fee, and started the release after signing in the separate tab.
- **Finished at 14:42:18 without the lender:** [`0x4af22b04…38a6`](https://testnet.explorer.nervos.org/transaction/0x4af22b042558173f454032237fd214b558b929f6dbc1921e67a49c66163f38a6), committed in block 23,428,626. Output 0 is the title Spore `0x6260f75f…c55e`, output 1 the 100 tNGN deposit, both locked to the buyer. Both inputs carry `since = 0x800000000000003c` (60 blocks). The page itself did not show the result, because the development PC's tunnel to the API dropped; the result was read from CKB and the live API.

## 18 December, evening: paid audit, usage, care steps, register, watchtower, tokens

**Live tests on the deployed version (before this work), all PASS:** e2e-live 18:47:19, e2e-tngn 18:48:11, pitch-demos 18:49:21, e2e-cooling 18:55:37, e2e-chain 19:00:21, e2e-features 19:00:49, e2e-title 19:01:09 UTC. The four core demos passed first, as C39 asks.

**Built (C19, C21, C34, C35, C38, C40, and the lender register).** Offline: `side-test.ts` 36/36, core vitest 73, ckb vitest 27.

**`e2e-side.ts` PASS 19:14:26 UTC, 15 s, against a staging copy of the API on the live testnet nodes:**
- Paid audit settled in 6.2 s, `0xdee63598cb613a9b1e4c71b1969a860bfeb49a0106742287faca6263ac327f57`: 1 CKB plus a 0.001 CKB route fee, as quoted by `dry_run`.
- Damaged file cancelled, `0x04b5762f68b621d90d40bac25362098b0ebe01abcf0e4e484bc7b89ee9701eb9`: the payer's node showed the money back, 2.0 s in all.
- 20 kWh bought with one payment in 0.9 s, `0xbb7508e18434eba6dda431052410d9e955af44f1b339b0ab72fb6f9b91322924`. The meter refused a repeat and made-up units.
- Two care steps held at once: one taken, one given back and confirmed after 0.4 s. Ownership did not move.

**Lender register:** entry [`0x12198c03…936e`](https://testnet.explorer.nervos.org/transaction/0x12198c03b975f0ceed91a796bfb95c1dc59c5408dac691c634e8da6796e5936e). The registrar's key is separate and the API does not load it, but it is kept on the same server.

**Watchtower:** a fourth fnn v0.10.1 on 127.0.0.1:8257 with only the `watchtower` and `info` modules, its own token key, and a gate on 127.0.0.1:8860. `check-watch.mjs` 8/8. Fiber keys its data by the id in the token, so each phone gets an id made from its own key.

**Corrections**
- fiber-js 0.10.1 cannot send a token to a watchtower (`fiber-wasm/src/lib.rs`), so the gate adds it.
- The Biscuit command-line tool is not needed: npm `@biscuit-auth/biscuit-wasm` 0.6.0 makes tokens that fnn accepts.
- A node refuses to start if its watchtower address does not answer. The phone tries the address first and goes on without it.

**Done later the same evening:** this version deployed, the gate's public address, and tokens on for the hub, lender and buyer nodes (see the next section).

**Browser run, 19:18 to 19:23 UTC** (local web app, staging API, throwaway key in place of JoyID), agreement `0x3d09c9171f725b50e8ce9e861f32916624e613076a2b73dafe941c040a66139c`:
- The lender showed as approved, read from CKB. The instalment payment checked the register first, `0xd8f7f61b9069f051…`, and its receipt was valid.
- 5 kWh bought, 1 used; the same unit a second time was refused. Ownership stayed at 0 of 7 until the instalment.
- Two care steps paid; the lender screen took one and gave one back. The page said "given back" after its own node confirmed it.
- The watchtower got the browser's channel, 8 revocations and 18 settlement updates, with no failures.

## titlo.xyz, node tokens live, JoyID sign-in (18 Dec 2026, 19:20 to 19:50 UTC)

- `https://titlo.xyz` and `www` serve the site over HTTPS; the old sslip.io address still works. Only Titlo's blocks in the shared proxy file changed.
- Node tokens are on for hub, lender and buyer nodes: `check-tokens.mjs` 12/12. `e2e-side.ts` PASS on the deployed version with tokens on, 19 s.
- **Sign-in with JoyID** in the header and on the home page, plus a "My agreements" page. One signature finds agreements on another device. The server matches the key that signed the acceptance; `signin-test.ts` 6/6, including an agreement that only names the caller's address.
- **Found while checking:** the demo button refused visitors ("the testnet wallet needs a top-up") with 45,736 CKB free. Demos that were accepted or opened hours ago and then left still held money back. They now hold it for two hours, and the wallet floor is 10,000 CKB instead of 20,000. `demo-limits-test` 13/13.
- **Deployed 19:43 UTC** (`20261218194242`). The live suite with tokens on had passed except `e2e-features.ts`, stopped by the wallet message above; rerun after the deploy: PASS 19:48:24, 18 checks. `e2e-side.ts` PASS, 14 s. `titlo.xyz`: pages 200, a new demo opens, live sign-in refuses a reused code.
- **Found while checking the live MCP server:** status, verify, invoice and rebate replies worded tNGN amounts as CKB ("0.001 CKB" for 800 tNGN). The data was right, the sentence was wrong. Fixed; `tools-test.ts` PASS with a currency check.

## Matching the description to the build (18 Dec 2026, 19:54 to 20:15 UTC)

**Public relays.** `relay-live.ts`, 20:00:57: instalment `0xd5f6cc18bc1cf9866e5ed5e2b56e94cfdaae0a9e6cbba13945376597bd37bcf0` paid buyer, relay 1, relay 2, lender in 2,023 ms; fee 200,100 shannons on 1 CKB; receipt valid; one day credited. Channels `0xf518872a…e6bb` and `0x07b9d80c…a9a5` opened with 600 CKB each and closed cooperatively afterwards.
- 499 CKB, as in `docs/public-nodes.md`, got no answer: fnn 0.10.1 reserves 100 CKB, which leaves 399, under the relays' 400 minimum (our reading; 600 worked at once).
- `build_router` adds 160 minutes per hop, but `send_payment_with_router` checks each channel's own `tlc_expiry_delta` (4 hours), so its own route is refused until the hop times are raised.

**Weekly record.** `weekly-live.ts`, 20:00:33 PASS: the server's own job, on a copy of one agreement with its dates moved back. 6 days: nothing. 8 days: `0xa130776a0d9097cf52abbbc97218e4a160faf0bb14995d28cd2f29d30742eb90`, read back with a valid signature and no raw receipt. No new payments: no second record.

**Corrections from the published Hire-Purchase Act** (lawcarenigeria.com; not checked by a lawyer)
- The cash-price duty is in section 2, not section 3. The contract checker and the description were wrong.
- Section 1 covers goods other than motor vehicles only up to 2,000 naira, so solar kits are probably outside the Act. The asset page, agreement page, letters, statement and rights pack no longer claim its protection for them.
- Section 6 needs a written request and 20 kobo for expenses. Section 9(5) lets the owner store a vehicle after three unpaid instalments. Both added.

**Corrections from the CBN regulations** (PDF read): section 9.1(b) lists non-custodial wallet services among those that need a licence, and section 16.1 sets 1 billion naira in capital. The description had implied that self-custody avoids this.

**Market figures** were compared with public sources, listed in `docs/product.md`; seven were corrected or attributed.

**Deployed `20261218200541` and rechecked (20:07 to 20:12 UTC).** `e2e-side.ts` PASS in 15 s. Public MCP: 16 tools, new statement wording, live status correct. `POST /audit` without payment gives 402. Pages answer 200.
- `e2e-features.ts` did **not** pass after this deploy: it stops at its first step, because the demo button refuses new agreements ("the testnet wallet needs a top-up"). Its last pass was 19:48 UTC, before these wording changes; `features-test.ts` and `legal-text-test.ts` cover the changed code offline.
- Cause: tonight's live test runs took the lender wallet from 55,000 to 27,948 free CKB, and five recent test demos still hold money back until 20:55 to 21:50. The wallet needs a faucet top-up; the limits were left as they are.

**Wallet topped up (20:14 UTC).** 100,000 testnet CKB from the faucet to the test buyer wallet, moved on to the demo wallet: `0x3fd6557f72d9fe35efc42f879abdb7c50fa46c3d27853280dce8542fa695121d`, 127,946.91 CKB free afterwards. New demos open again.

**`e2e-features.ts` (20:16 to 20:19 UTC): one failure.** Payments, holds, grace, rebate, Protected record, dispute, sharing and four AI answers passed. The AI affordability answer was refused (`ai_unavailable`) after three tries, because a number in it did not match the computed figures. That is the guard's intended behaviour, but the answer was not delivered in this run.

## New look (18 Dec 2026)

Home page, header, footer and shared styles redesigned. The layout style takes after zinc.com; the logo, colours, wording and drawings are Titlo's own. Geist fonts are downloaded at build time and served from our own address, so the payment page stays isolated (`crossOriginIsolated` true, fonts loaded). Checked at 375 and 1280 px against the local test API.

**First phone practice run, agreement `0x7b1f899c…` (20:18 to 20:22 UTC): no day paid.** The starter money arrived, but the channel did not open.
- First try: the funding request never completed, and a batch of the phone's requests arrived together at 20:21:46. A dropped connection is the likely cause, not proven.
- Second try: the hub got the channel request at 20:21:51, the browser went to the lender page at 20:22:04, and the hub gave up after five minutes. The node lives in the payment page, so leaving it stopped the channel. The 600 CKB and the tNGN are still in that node.
- Fixed: the payment page warns before you leave during any step, keeps the screen on where the browser allows it, and says to stay for 2 to 3 minutes and that the button can be pressed again.

**Browser run on the new design, 20:35 to 20:38 UTC** (local web app, live API and hub, empty browser storage, test key in place of JoyID), agreement `0x172887c1…`: leaving is blocked while busy and free afterwards; channel ready 2 min 19 s after the tap, funding tx `0xd0254f31fd59ad573e83c01c89923b9ba148f74b3dbaa19494ceb834dc1a93ba`; one day paid and credited 7.6 s after the tap; bike unlocked.
- Known limit: if a browser loses its saved node key but keeps the node's database, the page shows the old channel as ready although it cannot pay. Seen only in a test browser after a manual clean-up.

### Product redesign: buyer dashboard, lender workspace, verifier (18 Dec 2026, 20:57 UTC)

Frontend only. No API, contract or route changed. One new library: `lucide-react` 1.94.0 (icons).

- Brand: forest green, Manrope headings, Inter text, tabular figures. Emoji device icons replaced.
- `/account`: one dashboard for every asset type: left to pay, share paid, next payment, actions, receipts (signed log checked in the browser), ownership passport, technical details folded away.
- `/lender`: workspace with Overview, Requests, Collections, Agreements, Disputes, Portfolio, Payment channels, New agreement, Developers. Demo keys do not see the last three. Every figure is computed from `/portfolio/export`. No customer names or monthly history are shown, because none are stored.
- `/verify`: verdict first, then each check. `/docs`: developer page with examples.
- Checked: real receipt of agreement `0x172887c1…` valid, the same receipt with one changed digit not valid (live CKB testnet). Lender "Collect" and "Create agreement" pressed on local sample data. 18 pages at 320, 375, 768 and 1280 px: no sideways overflow. Payment page still `crossOriginIsolated`. Type check and production build pass.
- Not checked: JoyID and the browser payment were not run again on this design.

**Published 21:00 UTC; phone run checked 21:03 UTC.** Agreement `0x7b1f899c…` was accepted with a real JoyID passkey at 19:54 (signature type `JoyId`, record `0x65737032b741a00b4c042dc3a174e853bcf4829342ab2903a2948adff237a852`). It has no invoice and no receipt, and its node has no open channel at the hub. No phone payment has completed yet.

**Simpler path for first-time visitors, 21:09 to 21:15 UTC** (local web app, live API and hub, test key in place of JoyID, passphrase in place of the passkey), agreement `0xe8b1dcfbcb1ee1a1a384d2919affbd1d32101e5856c27b296dcca76af5369333`:
- The home page leads with one demo button. The agreement and payment pages show four steps: Sign, Get ready, Pay a day, Unlocked. Setup is one tap; extra features sit under **More options**.
- One tap to ready: 1 min 41 s. First payment, receipt check and unlock: 9 s. Reopening the wallet after a reload: 14 s and 25 s. A second day was paid, and its receipt showed **Valid receipt** on the verifier.
- Fixed: the page could save an empty receipt list before reading the saved one. Fixed: pressing the setup button again while a channel was opening could have started a second channel (this retry path was not exercised live).
- Home, agreement and payment pages at 320, 375, 768 and 1280 px: no sideways overflow.

**Simpler version published 21:19 UTC. First full run with JoyID, by Maris, on a phone as they report:** agreement `0x7b1f899ce8d5ec82f6699aab4f0345959e3baddbe2173f937e4bdd8c1323468f`. Accepted with a JoyID passkey 19:54:28 (`0x65737032b741a00b4c042dc3a174e853bcf4829342ab2903a2948adff237a852`); wallet started 21:27:19; invoice for 1 day 21:31:38; paid 21:31:45, payment hash `0x286dbf51aaf8f5e34311a9e468f0d544c92ff310c84ef8a98cb3d706c8736fb5`, 100.00 tNGN (testnet). `get_invoice` on the lender's node: `Paid`. The server keeps no device type, so the phone itself is not confirmed by the logs.

## Final check and demo film (18 Dec 2026, 22:07 to 22:45 UTC)

**Checked on the deployed version.** Offline: core 73, ckb 27, all eight API test scripts, type checks in seven packages. Deployed code matches the repository. Public MCP server: 16 tools, 3 resource templates, 3 prompts.

**Live, all PASS:** `pitch-demos` 22:14:25 (payment median 215 ms of 10; cancel to money back 122 ms of 5; receipt check 152 ms of 5), `e2e-live` 22:16:06, `e2e-side` 22:20:50, `contract-audit-live` 23/23, `e2e-tngn` 22:25:34 (release `0x1736a556fb67c7fde70c32458a6ce9e52cfa8ac0d632c1fffe980b3061097749`).
- The first `e2e-tngn` run stopped at "tNGN balance restored". The money was back (80,656.60 tNGN before and after); the test waited for every hold on the channel to clear, and another agreement had one open. The test now compares with its own starting point.

**Filmed agreement `0x207224cdca86400ba6dd56eb3ecf934bb33a9a4e24b323c529673c3a0d91510a`** (local copy of the same web app, live API and hub, real browser node; test key in place of JoyID, agreement to title in one run):
- Agreement `0x2c469839cdbc95bfb3812e0356b74156feea7fa30051dc6ab1672565e2a8eb55`; Protected record `0xbee9d4b97507cc1b2095c02592764640efe07367c1fcd96749fa371faf1f610b`; title and deposit released `0x38aa31e8be81d3f2cb2637be38c8b53bcf165fda2dc4a566f5442ed29c507a9b`, 24 s after the last payment.
- Channel ready after 260 s. The first payment took 43.5 s; the test buyer's hold stalled on the same hub in the same seconds, cause not found. The later payments took 4.4 to 5.5 s each.
- Swapped invoice refused in 0.17 s. A held day was given back from the lender's screen and confirmed by the buyer's node.
