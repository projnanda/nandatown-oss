//! Identities, signatures and chain hashes for single records.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ring::signature::{ED25519, Ed25519KeyPair, KeyPair, UnparsedPublicKey};
use sha2::{Digest, Sha256};
use unicode_normalization::is_nfc;

use crate::Error;
use crate::json::{MAX_SAFE_INTEGER, Value, canonical};

/// The only signature algorithm in v0.2.
pub const SIGNATURE_ALG: &str = "ed25519";

const BASE58: &[u8; 58] = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ED25519_MULTICODEC: [u8; 2] = [0xed, 0x01];
const DID_KEY_PREFIX: &str = "did:key:z";
/// Length of every Ed25519 did:key.
const DID_KEY_LEN: usize = 56;

/// Something that signs with an Ed25519 key without handing the key over.
///
/// The platform's key store (`nanda-identity`) implements this; tests use a ring key pair.
pub trait Signer {
    /// The raw 32-byte public key.
    fn public_key(&self) -> [u8; 32];
    /// The 64-byte Ed25519 signature of `message`.
    fn sign(&self, message: &[u8]) -> [u8; 64];
}

impl Signer for Ed25519KeyPair {
    fn public_key(&self) -> [u8; 32] {
        let mut key = [0u8; 32];
        key.copy_from_slice(KeyPair::public_key(self).as_ref());
        key
    }

    fn sign(&self, message: &[u8]) -> [u8; 64] {
        let mut signature = [0u8; 64];
        signature.copy_from_slice(Ed25519KeyPair::sign(self, message).as_ref());
        signature
    }
}

/// `did:key:z` plus the base58btc encoding of the ed25519-pub multicodec prefix and the key.
pub fn did_key_from_public_key(public_key: &[u8; 32]) -> String {
    let mut bytes = ED25519_MULTICODEC.to_vec();
    bytes.extend_from_slice(public_key);
    format!("{DID_KEY_PREFIX}{}", base58_encode(&bytes))
}

/// Decode an Ed25519 did:key. Every key has exactly one did:key spelling.
pub fn public_key_from_did_key(did: &str) -> Result<[u8; 32], Error> {
    // Every Ed25519 did:key is 56 characters. Checking first keeps decoding linear-time safe.
    if did.len() != DID_KEY_LEN {
        return Err(Error::DidKey(did.chars().take(64).collect()));
    }
    let encoded = did
        .strip_prefix(DID_KEY_PREFIX)
        .ok_or_else(|| Error::DidKey(did.to_string()))?;
    let raw = base58_decode(encoded).ok_or_else(|| Error::DidKey(did.to_string()))?;
    if raw.len() != 34 || raw[..2] != ED25519_MULTICODEC {
        return Err(Error::DidKey(did.to_string()));
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&raw[2..]);
    Ok(key)
}

fn base58_encode(bytes: &[u8]) -> String {
    let zeros = bytes.iter().take_while(|&&b| b == 0).count();
    // Base-58 digits, least significant first.
    let mut digits: Vec<u8> = Vec::new();
    for &byte in &bytes[zeros..] {
        let mut carry = u32::from(byte);
        for digit in &mut digits {
            carry += u32::from(*digit) << 8;
            *digit = (carry % 58) as u8;
            carry /= 58;
        }
        while carry > 0 {
            digits.push((carry % 58) as u8);
            carry /= 58;
        }
    }
    let mut out = "1".repeat(zeros);
    out.extend(digits.iter().rev().map(|&d| BASE58[d as usize] as char));
    out
}

fn base58_decode(text: &str) -> Option<Vec<u8>> {
    let ones = text.bytes().take_while(|&b| b == b'1').count();
    // Bytes, least significant first.
    let mut bytes: Vec<u8> = Vec::new();
    for ch in text.bytes().skip(ones) {
        let mut carry = BASE58.iter().position(|&c| c == ch)? as u32;
        for byte in &mut bytes {
            carry += u32::from(*byte) * 58;
            *byte = (carry & 0xff) as u8;
            carry >>= 8;
        }
        while carry > 0 {
            bytes.push((carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    let mut out = vec![0u8; ones];
    out.extend(bytes.iter().rev());
    Some(out)
}

/// True if every integer is in the RFC 8785 safe range and every string is NFC. Values built in
/// code can break these rules even though [`crate::parse`] never returns such a value.
fn is_strict(value: &Value) -> bool {
    match value {
        Value::Int(number) => number.unsigned_abs() <= MAX_SAFE_INTEGER as u64,
        Value::String(text) => is_nfc(text),
        Value::Array(items) => items.iter().all(is_strict),
        Value::Object(map) => map.iter().all(|(key, item)| is_nfc(key) && is_strict(item)),
        Value::Null | Value::Bool(_) => true,
    }
}

fn without_signature(record: &Value) -> Option<Value> {
    match record {
        Value::Object(map) => {
            let mut map = map.clone();
            map.remove("signature");
            Some(Value::Object(map))
        }
        _ => None,
    }
}

/// Sign every field except `signature`, after setting `signature_alg`. Returns a new record.
pub fn sign_record(record: &Value, signer: &dyn Signer) -> Result<Value, Error> {
    let Some(Value::Object(mut map)) = without_signature(record) else {
        return Err(Error::NotObject);
    };
    map.insert(
        "signature_alg".to_string(),
        Value::String(SIGNATURE_ALG.to_string()),
    );
    let unsigned = Value::Object(map);
    if !is_strict(&unsigned) {
        return Err(Error::NotStrict);
    }
    let signature = signer.sign(&canonical(&unsigned));
    let Value::Object(mut map) = unsigned else {
        unreachable!("built as an object above")
    };
    map.insert(
        "signature".to_string(),
        Value::String(format!("base64:{}", STANDARD.encode(signature))),
    );
    Ok(Value::Object(map))
}

/// True only if `signature` is the canonical base64 spelling of a valid Ed25519 signature over
/// the canonical bytes of every other field. Never panics.
pub fn verify_record(record: &Value, public_key: &[u8; 32]) -> bool {
    let Some(encoded) = record
        .get("signature")
        .and_then(Value::as_str)
        .and_then(|s| s.strip_prefix("base64:"))
    else {
        return false;
    };
    let Ok(signature) = STANDARD.decode(encoded) else {
        return false;
    };
    // One signature, one spelling: base64 has spare bits in its last character, and each
    // spelling would give the record a different chain hash.
    if STANDARD.encode(&signature) != encoded {
        return false;
    }
    let Some(unsigned) = without_signature(record) else {
        return false;
    };
    if !is_strict(&unsigned) {
        return false;
    }
    UnparsedPublicKey::new(&ED25519, public_key)
        .verify(&canonical(&unsigned), &signature)
        .is_ok()
}

/// `sha256:` plus the hex SHA-256 of the canonical bytes, signature included. `None` for a value
/// that is not a strict object, which has no canonical form.
pub fn chain_hash(record: &Value) -> Option<String> {
    if !matches!(record, Value::Object(_)) || !is_strict(record) {
        return None;
    }
    Some(format!(
        "sha256:{}",
        hex::encode(Sha256::digest(canonical(record)))
    ))
}

/// Why a single record fails [`check_record`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordFailure {
    NotObject,
    KeyId,
    Signature,
    ObserverIsSubject,
}

/// The checks a consumer can make with the record alone: the signature verifies under
/// `observer.key_id`, and that key is not `subject.id`. Identity is the key; the free-text
/// `observer.id` is not used. Says nothing about whether the observer is trusted.
pub fn check_record(record: &Value) -> Vec<RecordFailure> {
    if !matches!(record, Value::Object(_)) {
        return vec![RecordFailure::NotObject];
    }
    let mut failures = Vec::new();
    let key_id = record
        .get("observer")
        .and_then(|o| o.get("key_id"))
        .and_then(Value::as_str);
    match key_id.map(public_key_from_did_key) {
        Some(Ok(key)) => {
            if !verify_record(record, &key) {
                failures.push(RecordFailure::Signature);
            }
        }
        _ => failures.push(RecordFailure::KeyId),
    }
    if let Some(key_id) = key_id
        && record
            .get("subject")
            .and_then(|s| s.get("id"))
            .and_then(Value::as_str)
            == Some(key_id)
    {
        failures.push(RecordFailure::ObserverIsSubject);
    }
    failures
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse;

    fn key(seed: u8) -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&[seed; 32]).unwrap()
    }

    #[test]
    fn base58_round_trips_with_leading_zeros() {
        for bytes in [
            vec![],
            vec![0],
            vec![0, 0, 1],
            vec![255; 34],
            vec![0, 255, 0],
        ] {
            assert_eq!(base58_decode(&base58_encode(&bytes)).unwrap(), bytes);
        }
        assert_eq!(base58_encode(&[0, 0]), "11");
        assert_eq!(base58_decode("0OIl"), None);
    }

    #[test]
    fn did_key_round_trips_and_rejects_other_spellings() {
        let public = Signer::public_key(&key(7));
        let did = did_key_from_public_key(&public);
        assert!(did.starts_with("did:key:z6Mk"));
        assert_eq!(public_key_from_did_key(&did).unwrap(), public);
        let body = &did["did:key:z".len()..];
        for other in [
            format!("did:key:z1{body}"),
            format!("did:key:Z{body}"),
            format!("{did} "),
            "did:web:example.com".to_string(),
            "did:key:z6Mk".to_string(),
        ] {
            assert!(public_key_from_did_key(&other).is_err(), "{other}");
        }
    }

    fn signed(seed: u8) -> Value {
        let signer = key(seed);
        let did = did_key_from_public_key(&Signer::public_key(&signer));
        let record = parse(&format!(
            r#"{{"subject":{{"id":"x"}},"observer":{{"id":"anything","key_id":"{did}"}},"n":1}}"#
        ))
        .unwrap();
        sign_record(&record, &signer).unwrap()
    }

    #[test]
    fn sign_then_verify_and_detect_changes() {
        let record = signed(1);
        assert!(check_record(&record).is_empty());
        let Value::Object(mut map) = record.clone() else {
            panic!()
        };
        map.insert("n".into(), Value::Int(2));
        assert_eq!(
            check_record(&Value::Object(map)),
            vec![RecordFailure::Signature]
        );
        let other = Signer::public_key(&key(2));
        assert!(!verify_record(&record, &other));
    }

    #[test]
    fn rejects_a_respelled_or_malformed_signature() {
        let record = signed(3);
        let public = Signer::public_key(&key(3));
        let encoded = record.get("signature").and_then(Value::as_str).unwrap();
        let (head, _) = encoded.split_at(encoded.len() - 3);
        let last = encoded.as_bytes()[encoded.len() - 3];
        let index = STANDARD_ALPHABET.iter().position(|&c| c == last).unwrap();
        let respelled = format!("{head}{}==", STANDARD_ALPHABET[index | 0b11] as char);
        assert_ne!(respelled, encoded);
        for bad in [
            Value::String(respelled),
            Value::String("base64:!!".into()),
            Value::String("nope".into()),
            Value::Int(5),
        ] {
            let Value::Object(mut map) = record.clone() else {
                panic!()
            };
            map.insert("signature".into(), bad);
            assert!(!verify_record(&Value::Object(map), &public));
        }
        assert!(!verify_record(&Value::Null, &public));
    }

    const STANDARD_ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    #[test]
    fn a_subject_cannot_sign_its_own_record_but_observer_id_is_ignored() {
        let signer = key(4);
        let did = did_key_from_public_key(&Signer::public_key(&signer));
        let own = parse(&format!(
            r#"{{"subject":{{"id":"{did}"}},"observer":{{"id":"x","key_id":"{did}"}}}}"#
        ))
        .unwrap();
        assert_eq!(
            check_record(&sign_record(&own, &signer).unwrap()),
            vec![RecordFailure::ObserverIsSubject]
        );
        let free_text = parse(&format!(
            r#"{{"subject":{{"id":"same"}},"observer":{{"id":"same","key_id":"{did}"}}}}"#
        ))
        .unwrap();
        assert!(check_record(&sign_record(&free_text, &signer).unwrap()).is_empty());
    }

    #[test]
    fn values_built_in_code_must_still_be_strict() {
        let signer = key(5);
        let big = Value::Object([("n".to_string(), Value::Int(i64::MAX))].into());
        assert_eq!(sign_record(&big, &signer), Err(Error::NotStrict));
        assert_eq!(chain_hash(&big), None);
        let nfd = Value::Object([("s".to_string(), Value::String("e\u{301}".into()))].into());
        assert_eq!(chain_hash(&nfd), None);
        assert_eq!(chain_hash(&Value::Int(1)), None);
        assert_eq!(sign_record(&Value::Null, &signer), Err(Error::NotObject));
        assert_eq!(check_record(&Value::Null), vec![RecordFailure::NotObject]);
        let no_key = parse(r#"{"observer":{"key_id":7}}"#).unwrap();
        assert_eq!(check_record(&no_key), vec![RecordFailure::KeyId]);
        assert!(
            chain_hash(&parse(r#"{"a":1}"#).unwrap())
                .unwrap()
                .starts_with("sha256:")
        );
    }

    #[test]
    fn long_did_key_is_refused_before_decoding() {
        let long = format!("did:key:z{}", "2".repeat(1_000_000));
        let start = std::time::Instant::now();
        assert!(public_key_from_did_key(&long).is_err());
        assert!(start.elapsed().as_millis() < 100);
    }
}
