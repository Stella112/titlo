//! titlo-lock v3 (CKB testnet, corrections C4 and C29): guards a Titlo title Spore and the deposit cell.
//!
//! args (113 bytes) = x0[32] | n: u64 LE | buyer_lock_hash[32] | lender_lock_hash[32] | window_since: u64 LE | state: u8
//! state 0 = held, 1 = completion pending. window_since is a RELATIVE since value: the challenge window.
//!
//! Paths, chosen by WitnessArgs.lock of the first input in this script group:
//!   0x00 ‖ x_N  held -> buyer. The final receipt AND an input locked by lender_lock_hash: the lender's signature over
//!               this transaction is the completion authorisation.
//!   0x01/empty  agreed by both: inputs locked by lender_lock_hash and by buyer_lock_hash.
//!   0x03 ‖ x_N  held -> pending. The final receipt and an input locked by buyer_lock_hash. For a silent lender.
//!   0x04        pending -> buyer, once every input of the group is at least window_since old. Anyone may submit.
//!   0x05        pending -> held. The lender's challenge, only inside a transaction that publishes a challenge record
//!               (locked by the lender): CHALLENGE_TAG ‖ x0 ‖ units: u64 LE ‖ evidence_hash[32], with units < n.
//! There is no path that gives the lender anything without the buyer's signature.
//!
//! Every path except 0x01 keeps each guarded cell at the same index, with the same type script and data (Spore id and
//! content, token and amount). Its capacity may not fall, except in 0x04, where the group may pay up to 1 CKB of fee.
#![no_std]
#![no_main]

use ckb_std::{
    ckb_constants::Source,
    ckb_types::prelude::*,
    default_alloc, entry,
    error::SysError,
    high_level::{load_cell_capacity, load_cell_data, load_cell_lock, load_cell_lock_hash, load_cell_type_hash, load_input_since, load_script, load_script_hash, load_witness_args, QueryIter},
    since::Since,
};
use core::cmp::Ordering;
use sha2::{Digest, Sha256};

entry!(main);
default_alloc!();

const ARGS_LEN: usize = 113;
const STATE: usize = 112;
/// Upper bound on chain length checked on-chain (bounds cycles).
const MAX_N: u64 = 20_000;
const MAX_FEE: u64 = 100_000_000; // 1 CKB
/// Domain tag of the Titlo v2 hash chain (must match packages/core CHAIN_TAG).
const CHAIN_TAG: &[u8] = b"TITLO/chain/v2";
const CHALLENGE_TAG: &[u8] = b"TITLO/challenge/v1";
const RELATIVE: u64 = 1 << 63;

#[repr(i8)]
enum Error {
    BadArgs = 10,
    BadWitness = 11,
    ChainMismatch = 12,
    WrongDestination = 13,
    MissingSigner = 14,
    WindowOpen = 15,
    BadWindow = 16,
    Syscall = 17,
    FeeTooHigh = 18,
    OutputMissing = 19,
    TypeChanged = 20,
    DataChanged = 21,
    WrongState = 22,
    NoChallengeRecord = 23,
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

fn signed_by(hash: &[u8]) -> Result<(), Error> {
    if QueryIter::new(load_cell_lock_hash, Source::Input).any(|h| h[..] == hash[..]) { Ok(()) } else { Err(Error::MissingSigner) }
}

/// The witness carries x_N: hashing it n times gives x0.
fn check_receipt(l: &[u8], x0: &[u8], n: u64) -> Result<(), Error> {
    if l.len() != 33 { return Err(Error::BadWitness); }
    let mut cur = [0u8; 32];
    cur.copy_from_slice(&l[1..33]);
    for _ in 0..n {
        let mut h = Sha256::new();
        h.update(CHAIN_TAG);
        h.update(cur);
        cur.copy_from_slice(&h.finalize());
    }
    if cur[..] == x0[..] { Ok(()) } else { Err(Error::ChainMismatch) }
}

enum To<'a> { Lock(&'a [u8]), State(u8) }

/// Each guarded cell reappears at its own index, unchanged except for its lock.
fn check_moved(args: &[u8], to: To, max_fee: u64) -> Result<(), Error> {
    let me = load_script_hash()?;
    let mine = load_script()?;
    let (mut ins, mut outs) = (0u64, 0u64);
    for (i, lh) in QueryIter::new(load_cell_lock_hash, Source::Input).enumerate() {
        if lh != me { continue; }
        let out = match load_cell_lock(i, Source::Output) {
            Ok(s) => s,
            Err(SysError::IndexOutOfBound) => return Err(Error::OutputMissing),
            Err(e) => return Err(e.into()),
        };
        let right = match &to {
            To::Lock(h) => load_cell_lock_hash(i, Source::Output)?[..] == h[..],
            To::State(s) => {
                let a = out.args().raw_data();
                out.code_hash().as_slice() == mine.code_hash().as_slice()
                    && out.hash_type().as_slice() == mine.hash_type().as_slice()
                    && a.len() == ARGS_LEN && a[..STATE] == args[..STATE] && a[STATE] == *s
            }
        };
        if !right { return Err(Error::WrongDestination); }
        if load_cell_type_hash(i, Source::Input)? != load_cell_type_hash(i, Source::Output)? { return Err(Error::TypeChanged); }
        if load_cell_data(i, Source::Input)? != load_cell_data(i, Source::Output)? { return Err(Error::DataChanged); }
        let (a, b) = (load_cell_capacity(i, Source::Input)?, load_cell_capacity(i, Source::Output)?);
        ins = ins.checked_add(a).ok_or(Error::BadArgs)?;
        outs = outs.checked_add(b.min(a)).ok_or(Error::BadArgs)?; // extra capacity on one cell never hides a cut on another
    }
    if outs.saturating_add(max_fee) < ins { return Err(Error::FeeTooHigh); }
    Ok(())
}

fn run() -> Result<(), Error> {
    let script = load_script()?;
    let args = script.args().raw_data();
    if args.len() != ARGS_LEN { return Err(Error::BadArgs); }
    let x0 = &args[0..32];
    let n = le_u64(&args[32..40]);
    let buyer = &args[40..72];
    let lender = &args[72..104];
    let window = le_u64(&args[104..112]);
    let state = args[STATE];
    if n == 0 || n > MAX_N || state > 1 { return Err(Error::BadArgs); }

    let lock = match load_witness_args(0, Source::GroupInput) {
        Ok(w) => w.lock().to_opt().map(|b| b.raw_data()),
        // No witness, or one that is not WitnessArgs: no lock data -> agreed mode, which needs both signatures anyway.
        Err(SysError::IndexOutOfBound) | Err(SysError::Encoding) => None,
        Err(_) => return Err(Error::BadWitness),
    };
    let l: &[u8] = lock.as_ref().map(|b| &b[..]).unwrap_or(&[0x01]);
    let mode = l.first().copied().unwrap_or(0x01);
    let want = |s: u8| if state == s { Ok(()) } else { Err(Error::WrongState) };

    match mode {
        0x00 => {
            want(0)?;
            signed_by(lender)?;
            check_receipt(l, x0, n)?;
            check_moved(&args, To::Lock(buyer), 0)
        }
        0x01 => { signed_by(lender)?; signed_by(buyer) }
        0x03 => {
            want(0)?;
            if window & RELATIVE == 0 { return Err(Error::BadWindow); }
            signed_by(buyer)?;
            check_receipt(l, x0, n)?;
            check_moved(&args, To::State(1), 0)
        }
        0x04 => {
            want(1)?;
            if window & RELATIVE == 0 { return Err(Error::BadWindow); }
            let need = Since::new(window);
            for s in QueryIter::new(load_input_since, Source::GroupInput) {
                match Since::new(s).partial_cmp(&need) {
                    Some(Ordering::Greater) | Some(Ordering::Equal) => {}
                    _ => return Err(Error::WindowOpen),
                }
            }
            check_moved(&args, To::Lock(buyer), MAX_FEE)
        }
        0x05 => {
            want(1)?;
            signed_by(lender)?;
            let t = CHALLENGE_TAG.len();
            let published = QueryIter::new(load_cell_lock_hash, Source::Output).enumerate().any(|(i, h)| {
                h[..] == lender[..] && load_cell_data(i, Source::Output).map_or(false, |d| {
                    d.len() == t + 72 && d[..t] == *CHALLENGE_TAG && d[t..t + 32] == *x0 && le_u64(&d[t + 32..t + 40]) < n
                })
            });
            if !published { return Err(Error::NoChallengeRecord); }
            check_moved(&args, To::State(0), 0)
        }
        _ => Err(Error::BadWitness),
    }
}
