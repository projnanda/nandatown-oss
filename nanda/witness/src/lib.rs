//! Witness records for NANDA Town: signed facts about calls the platform relayed, and the rule
//! that ties a rating to one of them.
//!
//! The format is `dhritimandas/agent-evidence-schema` v0.2 (Apache-2.0). This crate is its Rust
//! implementation; `tests/vectors.rs` runs the same vectors as the Python reference, so both
//! produce the same bytes, the same signatures and the same binding results.
//!
//! - [`json`]: strict parsing and RFC 8785 canonical bytes.
//! - [`record`]: did:key identities, Ed25519 signing and verification, chain hashes. Signing goes
//!   through the [`Signer`] trait, so this crate holds no key; the key store is `nanda-identity`.
//! - [`binding`]: whether a rating is bound to a witness from a trusted proxy.
//!
//! Nothing here is wired into the server yet. JSON Schema validation is not part of this crate.
#![forbid(unsafe_code)]

pub mod binding;
pub mod json;
pub mod record;

pub use binding::{Failure, bound_reports, check_outcome_report};
pub use json::{Value, canonical, parse};
pub use record::{
    Signer, chain_hash, check_record, did_key_from_public_key, public_key_from_did_key,
    sign_record, verify_record,
};

/// Why a record could not be read, built or signed.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Error {
    #[error("invalid JSON at byte {0}")]
    Syntax(usize),
    #[error("number with a fraction or exponent at byte {0}")]
    Float(usize),
    #[error("integer outside +/-(2^53 - 1) at byte {0}")]
    IntegerRange(usize),
    #[error("NaN or Infinity is not JSON")]
    NonFinite,
    #[error("duplicate key: {0:?}")]
    DuplicateKey(String),
    #[error("object key is not printable ASCII: {0:?}")]
    NonAsciiKey(String),
    #[error("string is not in Unicode NFC: {0:?}")]
    NotNfc(String),
    #[error("lone UTF-16 surrogate in a \\u escape")]
    LoneSurrogate,
    #[error("nesting is too deep")]
    TooDeep,
    #[error("a record must be a JSON object")]
    NotObject,
    #[error("value has an integer outside +/-(2^53 - 1) or a string that is not NFC")]
    NotStrict,
    #[error("not an Ed25519 did:key: {0}")]
    DidKey(String),
}
