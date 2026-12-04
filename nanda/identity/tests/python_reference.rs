//! nanda-identity against the pinned Python harness's own outputs (tests/reference, recorded once outside this
//! repository; see provenance.json). Ed25519 is deterministic, so equal signature bytes mean each side verifies the
//! other's.

use std::path::Path;

use nanda_identity::{
    GRANT_TTL_SECONDS, SigningKey, agent_id, make_grant, session_proof, sign, verify_grant,
    verify_signature,
};
use nanda_records::canonical_json;
use nanda_records::pyjson::{Value, parse};

/// A reference file's rows, each read as Python's json.loads would (NaN and Infinity included).
fn rows(name: &str) -> Vec<Value> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/reference")
        .join(name);
    std::fs::read_to_string(path)
        .expect("reference file is readable")
        .lines()
        .map(|line| parse(line).expect("reference line parses"))
        .collect()
}

fn get<'a>(row: &'a Value, key: &str) -> &'a Value {
    match row {
        Value::Object(o) => o.get(key).unwrap_or_else(|| panic!("row has no {key}")),
        other => panic!("row is not an object: {other:?}"),
    }
}

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    match get(row, key) {
        Value::Str(s) => s,
        other => panic!("{key} is not a string: {other:?}"),
    }
}

fn number(value: &Value) -> f64 {
    match value {
        Value::Float(f) => *f,
        Value::Int(i) => i.as_str().parse().expect("integer"),
        other => panic!("not a number: {other:?}"),
    }
}

fn strings(value: &Value) -> Vec<String> {
    match value {
        Value::Array(items) => items
            .iter()
            .map(|v| match v {
                Value::Str(s) => s.clone(),
                other => panic!("not a string: {other:?}"),
            })
            .collect(),
        other => panic!("not an array: {other:?}"),
    }
}

fn assert_none_failed(what: &str, failures: &[String]) {
    assert!(
        failures.is_empty(),
        "{} {what} mismatch(es):\n{}",
        failures.len(),
        failures.join("\n")
    );
}

#[test]
fn ids_match_python() {
    let failures: Vec<String> = rows("ids.jsonl")
        .iter()
        .filter(|r| agent_id(text(r, "public_hex")) != text(r, "agent_id"))
        .map(|r| format!("{:?}", text(r, "public_hex")))
        .collect();
    assert_none_failed("id", &failures);
}

#[test]
fn signatures_are_byte_identical_to_pythons() {
    let mut failures = Vec::new();
    for r in rows("signatures.jsonl") {
        let payload = get(&r, "payload");
        let private = text(&r, "private");
        if canonical_json(payload) != text(&r, "canonical") {
            failures.push(format!("canonical form of {}", text(&r, "canonical")));
        }
        let key = SigningKey::from_private_hex(private).expect("recorded keys are valid");
        if key.public_hex() != text(&r, "public") {
            failures.push(format!("public key of {private}"));
        }
        if sign(private, payload).expect("valid key") != text(&r, "signature") {
            failures.push(format!("signature over {}", text(&r, "canonical")));
        }
        if !verify_signature(text(&r, "public"), payload, text(&r, "signature")) {
            failures.push(format!("Python's signature over {}", text(&r, "canonical")));
        }
    }
    assert_none_failed("signature", &failures);
}

#[test]
fn verify_signature_agrees_with_python_on_every_case() {
    let failures: Vec<String> = rows("verify.jsonl")
        .iter()
        .filter(|r| {
            let expected = matches!(get(r, "valid"), Value::Bool(true));
            let got = verify_signature(text(r, "public"), get(r, "payload"), text(r, "signature"));
            got != expected
        })
        .map(|r| text(r, "case").to_owned())
        .collect();
    assert_none_failed("verify_signature", &failures);
}

#[test]
fn session_proofs_are_byte_identical_to_pythons() {
    for r in rows("proofs.jsonl") {
        let proof = session_proof(
            text(&r, "session_private"),
            text(&r, "run_id"),
            text(&r, "name"),
        )
        .expect("valid key");
        assert_eq!(proof, text(&r, "proof"), "proof for {:?}", text(&r, "name"));
    }
}

#[test]
fn verify_grant_matches_python_case_by_case() {
    let mut failures = Vec::new();
    for r in rows("grants.jsonl") {
        let got = verify_grant(
            get(&r, "grant"),
            text(&r, "grant_signature"),
            text(&r, "controller_public"),
            text(&r, "run_id"),
            text(&r, "name"),
            text(&r, "proof"),
            number(get(&r, "now")),
        );
        let case = text(&r, "case");
        let Value::Object(outcome) = get(&r, "outcome") else {
            panic!("outcome is an object")
        };
        if outcome.get("ok").is_some() {
            if let Err(e) = got {
                failures.push(format!("{case}: Python accepts, Rust refuses ({e})"));
            }
        } else if let Some(Value::Str(message)) = outcome.get("error") {
            match got {
                Ok(()) => failures.push(format!("{case}: Python refuses, Rust accepts")),
                Err(e) if e.to_string() != *message => {
                    failures.push(format!("{case}: says {e:?}, Python says {message:?}"));
                }
                Err(_) => {}
            }
        } else if got.is_ok() {
            // Python crashes on these (provenance.json, known_divergences); Rust must at least refuse.
            failures.push(format!("{case}: Python crashes, Rust accepts"));
        }
    }
    assert_none_failed("verify_grant", &failures);
}

#[test]
fn make_grant_has_pythons_shape_and_verifies() {
    const NOW: f64 = 1764712345.25;
    for r in rows("make_grant.jsonl") {
        let wanted: Option<Vec<String>> = match get(&r, "permissions_in") {
            Value::Null => None,
            list => Some(strings(list)),
        };
        let asked: Option<Vec<&str>> = wanted
            .as_ref()
            .map(|p| p.iter().map(String::as_str).collect());
        let controller = SigningKey::generate();
        let issued = make_grant(
            &controller,
            "run-9",
            asked.as_deref(),
            GRANT_TTL_SECONDS,
            NOW,
        );
        let Value::Object(grant) = &issued.grant else {
            panic!("a grant is an object")
        };
        let mut keys: Vec<String> = grant.keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, strings(get(&r, "keys")));
        assert_eq!(
            strings(grant.get("permissions").expect("permissions")),
            strings(get(&r, "permissions"))
        );
        assert_eq!(
            number(grant.get("issued_at").expect("issued_at")),
            number(get(&r, "issued_at"))
        );
        assert_eq!(
            number(grant.get("expires_at").expect("expires_at")),
            number(get(&r, "expires_at"))
        );
        assert_eq!(
            grant.get("agent_id"),
            Some(&Value::Str(agent_id(&controller.public_hex())))
        );
        assert_eq!(issued.session_private.len(), 64);
        let proof = session_proof(&issued.session_private, "run-9", "alice").expect("valid key");
        verify_grant(
            &issued.grant,
            &issued.grant_signature,
            &controller.public_hex(),
            "run-9",
            "alice",
            &proof,
            NOW + 1.0,
        )
        .expect("a fresh grant verifies");
    }
}
