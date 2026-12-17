# Titlo build log

Evidence log for every phase gate. Times are UTC. Testnet only.

---

## Phase 0: Repo bootstrap and fact verification (MUST)

**Started:** 2026-12-17 ~15:17 UTC, on the builder's Windows workstation (`C:\FIBER`), not the VPS.

### Plan
- **Files:** `CLAUDE.md`, `.gitignore`, `.env.example` (names only), `pnpm-workspace.yaml`, `package.json`, `README.md` stub, §5 directory skeleton, `docs/build-log.md`.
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

| Fact (CLAUDE.md §4) | Result | Evidence |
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
