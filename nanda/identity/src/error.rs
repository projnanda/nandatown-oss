//! Why an identity operation was refused. Each message is the Python harness's `IdentityError` text, so a verdict
//! reads the same from either side (tests/reference/grants.jsonl).

/// A refusal from signing or from checking a grant. Non-exhaustive: the key store adds its own causes.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum IdentityError {
    /// The verifier's own clock is not a finite number of seconds.
    #[error("verifier clock must be a timestamp")]
    VerifierClock,
    /// A grant's `issued_at` or `expires_at` is not a finite number (booleans and strings included).
    #[error("grant {0} must be a timestamp")]
    GrantTimestamp(&'static str),
    /// The grant was issued for another run.
    #[error("grant names a different run")]
    DifferentRun,
    /// The grant's permissions are not a list of names.
    #[error("grant permissions must be a list of names")]
    Permissions,
    /// The verifier's clock is past the grant's `expires_at`.
    #[error("grant expired")]
    Expired,
    /// The pinned controller key did not sign this grant.
    #[error("grant signature does not verify against the pinned controller key")]
    GrantSignature,
    /// Whoever joins does not hold the grant's session key (or the grant names none).
    #[error("session proof does not verify against the grant's session key")]
    SessionProof,
    /// The grant is not a JSON object. Python crashes here (provenance.json, `known_divergences`).
    #[error("a grant must be a JSON object")]
    NotAGrant,
    /// Not a 32-byte Ed25519 private key, written in hex.
    #[error("not an Ed25519 private key: {0}")]
    BadKey(&'static str),
    /// The system's secure random source failed, so no new key could be made.
    #[error("the system's secure random source failed")]
    Random,
    /// A grant was asked for with no real clock or lifetime (Python would sign it anyway).
    #[error("cannot issue a grant: {0}")]
    BadRequest(&'static str),
    /// Not a grant bundle: an object holding `grant`, `grant_signature` and `session_private`.
    #[error("not a grant bundle")]
    BadBundle,
}
