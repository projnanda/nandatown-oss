//! NANDA Town portable identity (docs/NANDA_PORT.md, Phase 1): the Rust port of the Python harness's
//! `identity_portable.py`, checked against its recorded outputs (tests/reference).
//!
//! - [`agent_id`]: an agent's portable `did:town:` id, from its controller's public key.
//! - [`SigningKey`], [`sign`], [`verify_signature`]: Ed25519 over Python-exact canonical JSON, so signatures
//!   interoperate with the harness both ways.
//! - [`make_grant`], [`session_proof`], [`verify_grant`]: run grants, which let one disposable session key act in one
//!   run while the controller key stays put.
//!
//! The key store (the OS keychain, the harness's file layout, and importing it) is the next slice.

mod error;
mod grant;
mod hex;
mod key;

use nanda_records::fingerprint;
use nanda_records::pyjson::Value;

pub use error::IdentityError;
pub use grant::{
    DEFAULT_PERMISSIONS, GRANT_TTL_SECONDS, IssuedGrant, VerifiedGrant, make_grant,
    make_grant_with_session, session_proof, verify_grant,
};
pub use key::{SigningKey, sign, verify_signature};

/// How many hex digits of the fingerprint an id keeps.
const ID_DIGITS: usize = 24;

/// An agent's portable id: `did:town:` and the first 24 hex digits of the fingerprint of its controller's public key
/// (Python's `_agent_id`: `fingerprint(public_hex)` hashes the key as a JSON string).
pub fn agent_id(public_hex: &str) -> String {
    let print = fingerprint(&Value::Str(public_hex.to_owned()));
    let digest = print.strip_prefix("sha256:").unwrap_or(&print);
    format!("did:town:{}", &digest[..ID_DIGITS.min(digest.len())])
}

/// Seconds since the Unix epoch, as Python's `time.time()` gives them: the clock grants are issued and checked by.
pub fn unix_now() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64())
}
