//! Run grants and session proofs, as the harness makes and checks them. A grant is a signed, time-limited permission
//! for one disposable session key to act in one run: the long-lived controller key signs it and never leaves; only
//! the session key's private half does, and it is worthless outside that run.

use nanda_records::pyjson::{Object, Value};

use crate::agent_id;
use crate::error::IdentityError;
use crate::key::{SigningKey, sign, verify_signature};

/// The permissions a grant carries when none are named.
pub const DEFAULT_PERMISSIONS: [&str; 4] = ["join", "claim", "send", "ack"];

/// How long a grant lasts by default, in seconds.
pub const GRANT_TTL_SECONDS: f64 = 3600.0;

/// A grant, its controller signature, and the session key's private half to hand to whoever acts in the run.
/// `Debug` hides the session key: it is a live credential for the run.
#[derive(Clone)]
pub struct IssuedGrant {
    pub grant: Value,
    pub grant_signature: String,
    pub session_private: String,
}

impl std::fmt::Debug for IssuedGrant {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("IssuedGrant")
            .field("grant", &self.grant)
            .field("grant_signature", &self.grant_signature)
            .field("session_private", &"<redacted>")
            .finish()
    }
}

impl IssuedGrant {
    /// The bundle as Python's `make_grant` returns it, keys in its order: `grant`, `grant_signature`,
    /// `session_private`. A runner hands this on to whoever acts in the run.
    pub fn to_value(&self) -> Value {
        object([
            ("grant", self.grant.clone()),
            ("grant_signature", Value::Str(self.grant_signature.clone())),
            ("session_private", Value::Str(self.session_private.clone())),
        ])
    }

    /// A bundle read back: an object with a `grant` object and the two strings.
    pub fn from_value(bundle: &Value) -> Result<Self, IdentityError> {
        let Value::Object(fields) = bundle else {
            return Err(IdentityError::BadBundle);
        };
        match (
            fields.get("grant"),
            fields.get("grant_signature"),
            fields.get("session_private"),
        ) {
            (
                Some(grant @ Value::Object(_)),
                Some(Value::Str(signature)),
                Some(Value::Str(session)),
            ) => Ok(Self {
                grant: grant.clone(),
                grant_signature: signature.clone(),
                session_private: session.clone(),
            }),
            _ => Err(IdentityError::BadBundle),
        }
    }
}

/// What a grant allows, once `verify_grant` has checked the whole chain: what a run's coordinator reads next.
#[derive(Debug, Clone, PartialEq)]
pub struct VerifiedGrant {
    pub session_public: String,
    pub permissions: Vec<String>,
    pub issued_at: f64,
    pub expires_at: f64,
}

fn object(fields: impl IntoIterator<Item = (&'static str, Value)>) -> Value {
    let mut o = Object::new();
    for (key, value) in fields {
        o.insert(key.to_owned(), value);
    }
    Value::Object(o)
}

/// What a session key signs to join a run under its grant.
fn join_payload(run_id: &str, name: &str) -> Value {
    object([
        ("purpose", Value::Str("join".to_owned())),
        ("run_id", Value::Str(run_id.to_owned())),
        ("name", Value::Str(name.to_owned())),
    ])
}

/// Python's `Keystore.make_grant` once the controller key is in hand: a new session key, allowed `permissions`
/// (sorted; the defaults when None) in `run_id` from `now` for `ttl` seconds, signed by `controller`. Unlike
/// Python, it refuses a clock or lifetime that is not a finite, positive time rather than sign one.
pub fn make_grant(
    controller: &SigningKey,
    run_id: &str,
    permissions: Option<&[&str]>,
    ttl: f64,
    now: f64,
) -> Result<IssuedGrant, IdentityError> {
    make_grant_with_session(
        controller,
        SigningKey::generate()?,
        run_id,
        permissions,
        ttl,
        now,
    )
}

/// `make_grant` with the session key given rather than made: for checking the output byte for byte against
/// Python's (tests/reference/make_grant_bytes.jsonl). Use `make_grant`.
#[doc(hidden)]
pub fn make_grant_with_session(
    controller: &SigningKey,
    session: SigningKey,
    run_id: &str,
    permissions: Option<&[&str]>,
    ttl: f64,
    now: f64,
) -> Result<IssuedGrant, IdentityError> {
    if !now.is_finite() {
        return Err(IdentityError::BadRequest("the clock must be a finite time"));
    }
    if !(ttl.is_finite() && ttl > 0.0) {
        return Err(IdentityError::BadRequest(
            "a grant must last a finite, positive time",
        ));
    }
    let mut allowed: Vec<String> = permissions
        .unwrap_or(&DEFAULT_PERMISSIONS)
        .iter()
        .map(|p| (*p).to_owned())
        .collect();
    // Python sorts by code point; UTF-8 byte order is the same order.
    allowed.sort();
    let grant = object([
        ("agent_id", Value::Str(agent_id(&controller.public_hex()))),
        ("run_id", Value::Str(run_id.to_owned())),
        ("session_public", Value::Str(session.public_hex())),
        (
            "permissions",
            Value::Array(allowed.into_iter().map(Value::Str).collect()),
        ),
        ("issued_at", Value::Float(now)),
        ("expires_at", Value::Float(now + ttl)),
    ]);
    let grant_signature = controller.sign(&grant);
    Ok(IssuedGrant {
        grant,
        grant_signature,
        session_private: session.private_hex(),
    })
}

/// Python's `session_proof`: the session key's signature over joining `run_id` as `name`.
pub fn session_proof(
    session_private_hex: &str,
    run_id: &str,
    name: &str,
) -> Result<String, IdentityError> {
    sign(session_private_hex, &join_payload(run_id, name))
}

/// Python's `_finite_timestamp`: a finite number of seconds. Booleans and strings are refused, and an integer too
/// big for a float overflows to "not a timestamp", as `float(value)` does in Python.
fn timestamp(value: Option<&Value>, field: &'static str) -> Result<f64, IdentityError> {
    let seconds = match value {
        Some(Value::Float(f)) => *f,
        Some(Value::Int(i)) => i.as_str().parse::<f64>().unwrap_or(f64::INFINITY),
        _ => return Err(IdentityError::GrantTimestamp(field)),
    };
    if seconds.is_finite() {
        Ok(seconds)
    } else {
        Err(IdentityError::GrantTimestamp(field))
    }
}

/// The permission names, if `value` is a list of names.
fn permission_names(value: Option<&Value>) -> Option<Vec<String>> {
    let Some(Value::Array(items)) = value else {
        return None;
    };
    items
        .iter()
        .map(|p| match p {
            Value::Str(s) => Some(s.clone()),
            _ => None,
        })
        .collect()
}

/// Python's `verify_grant`: the grant's terms, but only if the whole chain holds. The pinned controller signed this
/// grant, for this run, with a list of permission names, and it has not expired at `now`; and whoever joins as
/// `name` holds the grant's session key. The checks run in Python's order, so each refusal is the one Python gives.
pub fn verify_grant(
    grant: &Value,
    grant_signature: &str,
    controller_public: &str,
    run_id: &str,
    name: &str,
    proof: &str,
    now: f64,
) -> Result<VerifiedGrant, IdentityError> {
    if !now.is_finite() {
        return Err(IdentityError::VerifierClock);
    }
    let Value::Object(fields) = grant else {
        return Err(IdentityError::NotAGrant);
    };
    if !matches!(fields.get("run_id"), Some(Value::Str(r)) if r == run_id) {
        return Err(IdentityError::DifferentRun);
    }
    let permissions =
        permission_names(fields.get("permissions")).ok_or(IdentityError::Permissions)?;
    let issued_at = timestamp(fields.get("issued_at"), "issued_at")?;
    let expires_at = timestamp(fields.get("expires_at"), "expires_at")?;
    if now > expires_at {
        return Err(IdentityError::Expired);
    }
    if !verify_signature(controller_public, grant, grant_signature) {
        return Err(IdentityError::GrantSignature);
    }
    // Python crashes on a grant without a string session_public; here it simply has no session key to prove.
    let Some(Value::Str(session_public)) = fields.get("session_public") else {
        return Err(IdentityError::SessionProof);
    };
    if !verify_signature(session_public, &join_payload(run_id, name), proof) {
        return Err(IdentityError::SessionProof);
    }
    Ok(VerifiedGrant {
        session_public: session_public.clone(),
        permissions,
        issued_at,
        expires_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issued() -> (SigningKey, IssuedGrant) {
        let controller = SigningKey::generate().expect("a key");
        let grant =
            make_grant(&controller, "run-1", None, GRANT_TTL_SECONDS, 1000.5).expect("a grant");
        (controller, grant)
    }

    #[test]
    fn debug_never_shows_the_session_key() {
        let (_, g) = issued();
        let shown = format!("{g:?}");
        assert!(!shown.contains(&g.session_private));
        assert!(shown.contains(&g.grant_signature));
    }

    #[test]
    fn refuses_a_grant_with_no_real_clock_or_lifetime() {
        let controller = SigningKey::generate().expect("a key");
        let make = |ttl, now| make_grant(&controller, "r", None, ttl, now).map(|_| ());
        let clock = Err(IdentityError::BadRequest("the clock must be a finite time"));
        let lifetime = Err(IdentityError::BadRequest(
            "a grant must last a finite, positive time",
        ));
        assert_eq!(make(60.0, f64::NAN), clock);
        assert_eq!(make(f64::INFINITY, 1.0), lifetime);
        assert_eq!(make(0.0, 1.0), lifetime);
        assert_eq!(make(-5.0, 1.0), lifetime);
    }

    #[test]
    fn a_bundle_that_is_not_a_grant_bundle_is_refused() {
        assert_eq!(
            IssuedGrant::from_value(&Value::Null).map(|_| ()),
            Err(IdentityError::BadBundle)
        );
    }

    #[test]
    fn a_fresh_grant_verifies_until_it_expires() {
        let (controller, g) = issued();
        let proof = session_proof(&g.session_private, "run-1", "alice").expect("valid key");
        let check = |now| {
            verify_grant(
                &g.grant,
                &g.grant_signature,
                &controller.public_hex(),
                "run-1",
                "alice",
                &proof,
                now,
            )
        };
        let terms = check(1001.0).expect("a fresh grant verifies");
        assert_eq!(terms.permissions, ["ack", "claim", "join", "send"]);
        assert_eq!(
            (terms.issued_at, terms.expires_at),
            (1000.5, 1000.5 + GRANT_TTL_SECONDS)
        );
        assert!(check(1000.5 + GRANT_TTL_SECONDS).is_ok());
        assert_eq!(
            check(1000.5 + GRANT_TTL_SECONDS + 0.001),
            Err(IdentityError::Expired)
        );
    }

    #[test]
    fn default_permissions_are_sorted() {
        let (_, g) = issued();
        let Value::Object(fields) = &g.grant else {
            panic!("an object")
        };
        assert_eq!(
            fields.get("permissions"),
            Some(&Value::Array(
                ["ack", "claim", "join", "send"]
                    .map(|p| Value::Str(p.to_owned()))
                    .to_vec()
            ))
        );
    }

    #[test]
    fn a_grant_that_is_not_an_object_is_refused() {
        assert_eq!(
            verify_grant(&Value::Array(vec![]), "", "", "run-1", "a", "", 1.0),
            Err(IdentityError::NotAGrant)
        );
    }

    #[test]
    fn a_session_proof_needs_a_real_key() {
        assert_eq!(
            session_proof("not a key", "r", "n"),
            Err(IdentityError::BadKey("not hex"))
        );
    }
}
