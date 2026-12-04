//! Ed25519 keys and signatures over canonical JSON, as the harness makes them: a key is its 32-byte seed in hex (what
//! Python's `private_bytes_raw().hex()` writes), and a signature covers `canonical_json(payload)`'s UTF-8 bytes.
//! Ed25519 is deterministic, so the same key and payload give the same signature bytes on both sides.

use nanda_records::canonical_json;
use nanda_records::pyjson::Value;
use ring::rand::{SecureRandom, SystemRandom};
use ring::signature::{ED25519, Ed25519KeyPair, KeyPair, UnparsedPublicKey};

use crate::error::IdentityError;
use crate::hex::from_hex;

const SEED_LEN: usize = 32;

/// An Ed25519 private key. `Debug` shows only the public half, so a logged key leaks nothing.
pub struct SigningKey {
    pair: Ed25519KeyPair,
    seed: [u8; SEED_LEN],
}

impl SigningKey {
    /// A key from its 32-byte seed in hex, read as Python's `bytes.fromhex` reads it.
    pub fn from_private_hex(private_hex: &str) -> Result<Self, IdentityError> {
        let bytes = from_hex(private_hex).ok_or(IdentityError::BadKey("not hex"))?;
        let seed: [u8; SEED_LEN] = bytes
            .try_into()
            .map_err(|_| IdentityError::BadKey("not 32 bytes"))?;
        Self::from_seed(seed)
    }

    /// A new key from the system's secure random source; an error, never a panic, if that source fails.
    pub fn generate() -> Result<Self, IdentityError> {
        let mut seed = [0u8; SEED_LEN];
        SystemRandom::new()
            .fill(&mut seed)
            .map_err(|_| IdentityError::Random)?;
        Self::from_seed(seed)
    }

    fn from_seed(seed: [u8; SEED_LEN]) -> Result<Self, IdentityError> {
        let pair = Ed25519KeyPair::from_seed_unchecked(&seed)
            .map_err(|_| IdentityError::BadKey("rejected seed"))?;
        Ok(Self { pair, seed })
    }

    /// The public key in lowercase hex, as Python's `public_bytes_raw().hex()` writes it.
    pub fn public_hex(&self) -> String {
        hex::encode(self.pair.public_key().as_ref())
    }

    /// The private seed in lowercase hex. Only a run grant's session key ever leaves its owner this way.
    pub fn private_hex(&self) -> String {
        hex::encode(self.seed)
    }

    /// The signature over `canonical_json(payload)`, in lowercase hex.
    pub fn sign(&self, payload: &Value) -> String {
        hex::encode(self.pair.sign(canonical_json(payload).as_bytes()).as_ref())
    }
}

impl std::fmt::Debug for SigningKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SigningKey")
            .field("public", &self.public_hex())
            .finish_non_exhaustive()
    }
}

/// Python's `_sign(private_hex, payload)`.
pub fn sign(private_hex: &str, payload: &Value) -> Result<String, IdentityError> {
    Ok(SigningKey::from_private_hex(private_hex)?.sign(payload))
}

/// Python's `verify_signature`: true only for a valid signature by that key over `canonical_json(payload)`; any
/// unreadable key or signature is false, never an error.
#[must_use]
pub fn verify_signature(public_hex: &str, payload: &Value, signature_hex: &str) -> bool {
    verify_message(
        public_hex,
        canonical_json(payload).as_bytes(),
        signature_hex,
    )
}

/// A signature check over raw bytes, as `cryptography`'s `Ed25519PublicKey.verify` makes it: cofactorless, refusing
/// S at or above the group order and a non-canonical R (tests/reference/ed25519_edges.jsonl pins this).
fn verify_message(public_hex: &str, message: &[u8], signature_hex: &str) -> bool {
    let (Some(public), Some(signature)) = (from_hex(public_hex), from_hex(signature_hex)) else {
        return false;
    };
    UnparsedPublicKey::new(&ED25519, public)
        .verify(message, &signature)
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_never_shows_the_private_seed() {
        let key = SigningKey::generate().expect("a key");
        let shown = format!("{key:?}");
        assert!(shown.contains(&key.public_hex()));
        assert!(!shown.contains(&key.private_hex()));
    }

    #[test]
    fn a_key_round_trips_through_its_hex() {
        let key = SigningKey::generate().expect("a key");
        let again = SigningKey::from_private_hex(&key.private_hex()).expect("its own hex");
        assert_eq!(again.public_hex(), key.public_hex());
    }

    #[test]
    fn refuses_a_seed_that_is_not_32_bytes_of_hex() {
        assert_eq!(
            SigningKey::from_private_hex("abcd").map(|_| ()),
            Err(IdentityError::BadKey("not 32 bytes"))
        );
        assert_eq!(
            SigningKey::from_private_hex("zz").map(|_| ()),
            Err(IdentityError::BadKey("not hex"))
        );
    }

    #[test]
    fn two_generated_keys_differ() {
        let key = || SigningKey::generate().expect("a key");
        assert_ne!(key().public_hex(), key().public_hex());
    }

    /// 40 Ed25519 edge vectors with the pinned environment's verdicts (tests/reference/ed25519_edges.jsonl): S at
    /// or above the group order, non-canonical and small-order public keys, mixed-order keys and R. They pin the
    /// verifier's strictness, so a change of library cannot quietly change which signatures pass.
    #[test]
    fn edge_signatures_get_the_pinned_verdicts() {
        use nanda_records::pyjson::parse;
        let text = include_str!("../tests/reference/ed25519_edges.jsonl");
        let field = |row: &Value, key: &str| match row {
            Value::Object(o) => o.get(key).cloned().expect("field"),
            _ => panic!("a row is an object"),
        };
        let mut checked = 0;
        for line in text.lines() {
            let row = parse(line).expect("reference line");
            let s = |key| match field(&row, key) {
                Value::Str(s) => s,
                other => panic!("{key} is not a string: {other:?}"),
            };
            let message = from_hex(&s("message")).expect("hex message");
            let expected = field(&row, "valid") == Value::Bool(true);
            assert_eq!(
                verify_message(&s("public"), &message, &s("signature")),
                expected,
                "{}",
                s("case")
            );
            checked += 1;
        }
        assert_eq!(checked, 40);
    }
}
