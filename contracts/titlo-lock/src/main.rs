//! titlo-lock (CKB testnet): guards a Titlo title Spore and the deposit cell.
//!
//! args (112 bytes) = x0[32] | n: u64 LE | buyer_lock_hash[32] | lender_lock_hash[32] | timeout_since: u64 LE
//!
//! Unlock paths, chosen by WitnessArgs.lock of the first input in this script group:
//!   0x00 ‖ x[32]  (a) final receipt: SHA256^n(x) == x0, and EVERY output is locked by buyer_lock_hash
//!                     (anyone may submit it; the cells can only go to the buyer), and total output capacity
//!                     >= this group's input capacity - 1 CKB (fee cap).
//!   0x01 / empty  (b) co-sign: the tx also spends an input locked by lender_lock_hash AND one locked by
//!                     buyer_lock_hash (those locks verify their own signatures).
//!   0x02          (c) lender reclaim after timeout: an input locked by lender_lock_hash, timeout_since != 0,
//!                     and every input of this group has since >= timeout_since (same metric/flags).
#![no_std]
#![no_main]

use ckb_std::{
    ckb_constants::Source,
    default_alloc, entry,
    error::SysError,
    high_level::{load_cell_capacity, load_cell_lock_hash, load_input_since, load_script, load_witness_args, QueryIter},
    since::Since,
};
use core::cmp::Ordering;
use sha2::{Digest, Sha256};

entry!(main);
default_alloc!();

const ARGS_LEN: usize = 112;
/// Upper bound on chain length checked on-chain (bounds cycles).
const MAX_N: u64 = 20_000;
/// Path (a) fee cap: outputs (all to the buyer) must keep >= group input capacity - MAX_FEE.
/// x_N is seen by Fiber routing nodes on settlement; this stops anyone burning the deposit as fee.
const MAX_FEE: u64 = 100_000_000; // 1 CKB

#[repr(i8)]
enum Error {
    BadArgs = 10,
    BadWitness = 11,
    ChainMismatch = 12,
    OutputNotBuyer = 13,
    MissingCosigner = 14,
    TimeoutNotReached = 15,
    NoTimeout = 16,
    Syscall = 17,
    FeeTooHigh = 18,
}

impl From<SysError> for Error {
    fn from(_: SysError) -> Self { Error::Syscall }
}

fn main() -> i8 {
    match run() { Ok(()) => 0, Err(e) => e as i8 }
}

fn le_u64(b: &[u8]) -> u64 {
    let mut a = [0u8; 8];
    a.copy_from_slice(b);
    u64::from_le_bytes(a)
}

fn has_input_with_lock(hash: &[u8]) -> bool {
    QueryIter::new(load_cell_lock_hash, Source::Input).any(|h| h[..] == hash[..])
}

fn run() -> Result<(), Error> {
    let script = load_script()?;
    let args = script.args().raw_data();
    if args.len() != ARGS_LEN { return Err(Error::BadArgs); }
    let x0 = &args[0..32];
    let n = le_u64(&args[32..40]);
    let buyer = &args[40..72];
    let lender = &args[72..104];
    let timeout = le_u64(&args[104..112]);
    if n == 0 || n > MAX_N { return Err(Error::BadArgs); }

    let lock = match load_witness_args(0, Source::GroupInput) {
        Ok(w) => w.lock().to_opt().map(|b| b.raw_data()),
        // No witness, or one that is not WitnessArgs (e.g. "0x"): no lock data -> co-sign mode (needs both locks anyway).
        Err(SysError::IndexOutOfBound) | Err(SysError::Encoding) => None,
        Err(_) => return Err(Error::BadWitness),
    };
    let mode = lock.as_ref().and_then(|l| l.first().copied()).unwrap_or(0x01);

    match mode {
        0x00 => {
            let l = lock.ok_or(Error::BadWitness)?;
            if l.len() != 33 { return Err(Error::BadWitness); }
            let mut cur: [u8; 32] = [0; 32];
            cur.copy_from_slice(&l[1..33]);
            for _ in 0..n {
                let d = Sha256::digest(cur);
                cur.copy_from_slice(&d);
            }
            if cur[..] != x0[..] { return Err(Error::ChainMismatch); }
            if QueryIter::new(load_cell_lock_hash, Source::Output).any(|h| h[..] != buyer[..]) {
                return Err(Error::OutputNotBuyer);
            }
            let mut ins: u64 = 0;
            for c in QueryIter::new(load_cell_capacity, Source::GroupInput) { ins = ins.checked_add(c).ok_or(Error::BadArgs)?; }
            let mut outs: u64 = 0;
            for c in QueryIter::new(load_cell_capacity, Source::Output) { outs = outs.checked_add(c).ok_or(Error::BadArgs)?; }
            if outs.saturating_add(MAX_FEE) < ins { return Err(Error::FeeTooHigh); }
            Ok(())
        }
        0x01 => {
            if has_input_with_lock(lender) && has_input_with_lock(buyer) { Ok(()) } else { Err(Error::MissingCosigner) }
        }
        0x02 => {
            if timeout == 0 { return Err(Error::NoTimeout); }
            if !has_input_with_lock(lender) { return Err(Error::MissingCosigner); }
            let want = Since::new(timeout);
            for s in QueryIter::new(load_input_since, Source::GroupInput) {
                match Since::new(s).partial_cmp(&want) {
                    Some(Ordering::Greater) | Some(Ordering::Equal) => {}
                    _ => return Err(Error::TimeoutNotReached),
                }
            }
            Ok(())
        }
        _ => Err(Error::BadWitness),
    }
}
