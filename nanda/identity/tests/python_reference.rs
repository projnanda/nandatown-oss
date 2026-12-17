//! nanda-identity against the pinned Python harness's own outputs (tests/reference, recorded once outside this
//! repository; see provenance.json). Ed25519 is deterministic, so equal signature bytes mean each side verifies the
//! other's.

use std::path::Path;

use nanda_identity::{
    GRANT_TTL_SECONDS, IssuedGrant, SigningKey, agent_id, make_grant, make_grant_with_session,
    session_proof, sign, verify_grant, verify_signature,
};
use nanda_records::canonical_json;
use nanda_records::pyjson::{Value, parse};

/// A reference file's rows, each read as Python's json.loads would (NaN and Infinity included). The count guards
/// against a truncated or emptied file passing for want of rows.
fn rows(name: &str, count: usize) -> Vec<Value> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/reference")
        .join(name);
    let rows: Vec<Value> = std::fs::read_to_string(path)
        .expect("reference file is readable")
        .lines()
        .map(|line| parse(line).expect("reference line parses"))
        .collect();
    assert_eq!(
        rows.len(),
        count,
        "{name} has {} rows, not {count}",
        rows.len()
    );
    rows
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

fn float(value: &Value) -> f64 {
    match value {
        Value::Float(f) => *f,
        other => panic!("not a float (an int would sign different bytes): {other:?}"),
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

fn permissions_in(row: &Value) -> Option<Vec<String>> {
    match get(row, "permissions_in") {
        Value::Null => None,
        list => Some(strings(list)),
    }
}

fn as_strs(list: &Option<Vec<String>>) -> Option<Vec<&str>> {
    list.as_ref()
        .map(|p| p.iter().map(String::as_str).collect())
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
    let failures: Vec<String> = rows("ids.jsonl", 46)
        .iter()
        .filter(|r| agent_id(text(r, "public_hex")) != text(r, "agent_id"))
        .map(|r| format!("{:?}", text(r, "public_hex")))
        .collect();
    assert_none_failed("id", &failures);
}

#[test]
fn signatures_are_byte_identical_to_pythons() {
    let mut failures = Vec::new();
    for r in rows("signatures.jsonl", 104) {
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
    let failures: Vec<String> = rows("verify.jsonl", 16)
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
    for r in rows("proofs.jsonl", 4) {
        let proof = session_proof(
            text(&r, "session_private"),
            text(&r, "run_id"),
            text(&r, "name"),
        )
        .expect("valid key");
        assert_eq!(proof, text(&r, "proof"), "proof for {:?}", text(&r, "name"));
    }
}

/// One grant case against its recorded outcome: `{"ok": true}`, `{"error": message}` or `{"crash": type}` (where
/// Rust must refuse; provenance.json, known_divergences). Any other shape is a broken reference file.
fn grant_case(r: &Value) -> Option<String> {
    let grant = get(r, "grant");
    let got = verify_grant(
        grant,
        text(r, "grant_signature"),
        text(r, "controller_public"),
        text(r, "run_id"),
        text(r, "name"),
        text(r, "proof"),
        number(get(r, "now")),
    );
    let case = text(r, "case");
    let Value::Object(outcome) = get(r, "outcome") else {
        panic!("{case}: outcome is not an object")
    };
    match (
        outcome.get("ok"),
        outcome.get("error"),
        outcome.get("crash"),
        got,
    ) {
        (Some(Value::Bool(true)), None, None, Ok(verified)) => {
            // What the verifier hands back is the grant it checked.
            let Value::Object(fields) = grant else {
                return Some(format!("{case}: accepted a grant that is not an object"));
            };
            let session = fields.get("session_public");
            (session != Some(&Value::Str(verified.session_public.clone())))
                .then(|| format!("{case}: verified session key differs from the grant's"))
        }
        (Some(Value::Bool(true)), None, None, Err(e)) => {
            Some(format!("{case}: Python accepts, Rust refuses ({e})"))
        }
        (None, Some(Value::Str(message)), None, Err(e)) => (e.to_string() != *message)
            .then(|| format!("{case}: says {e:?}, Python says {message:?}")),
        (None, Some(Value::Str(_)), None, Ok(_)) => {
            Some(format!("{case}: Python refuses, Rust accepts"))
        }
        (None, None, Some(Value::Str(_)), Err(_)) => None,
        (None, None, Some(Value::Str(_)), Ok(_)) => {
            Some(format!("{case}: Python crashes, Rust accepts"))
        }
        _ => panic!("{case}: an outcome of an unknown shape: {outcome:?}"),
    }
}

#[test]
fn verify_grant_matches_python_case_by_case() {
    let failures: Vec<String> = rows("grants.jsonl", 30)
        .iter()
        .filter_map(grant_case)
        .collect();
    assert_none_failed("verify_grant", &failures);
}

#[test]
fn make_grant_has_pythons_shape_and_verifies() {
    const NOW: f64 = 1764712345.25;
    for r in rows("make_grant.jsonl", 3) {
        let wanted = permissions_in(&r);
        let controller = SigningKey::generate().expect("a key");
        let issued = make_grant(
            &controller,
            "run-9",
            as_strs(&wanted).as_deref(),
            GRANT_TTL_SECONDS,
            NOW,
        )
        .expect("a valid request");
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
            float(grant.get("issued_at").expect("issued_at")),
            float(get(&r, "issued_at"))
        );
        assert_eq!(
            float(grant.get("expires_at").expect("expires_at")),
            float(get(&r, "expires_at"))
        );
        assert_eq!(
            Some(issued.session_private.len()),
            usize::try_from(number(get(&r, "session_private_hex_len")) as u64).ok()
        );
        let proof = session_proof(&issued.session_private, "run-9", "alice").expect("valid key");
        let verdict = verify_grant(
            &issued.grant,
            &issued.grant_signature,
            &controller.public_hex(),
            "run-9",
            "alice",
            &proof,
            NOW + 1.0,
        );
        assert_eq!(
            verdict.is_ok(),
            matches!(get(get(&r, "verifies"), "ok"), Value::Bool(true))
        );
        assert_eq!(
            grant.get("agent_id"),
            Some(&Value::Str(agent_id(&controller.public_hex())))
        );
    }
}

#[test]
fn make_grant_is_byte_identical_to_pythons_given_the_same_keys() {
    for r in rows("make_grant_bytes.jsonl", 4) {
        let controller =
            SigningKey::from_private_hex(text(&r, "controller_private")).expect("recorded key");
        let session = SigningKey::from_private_hex(text(&r, "session_seed")).expect("recorded key");
        let wanted = permissions_in(&r);
        let issued = make_grant_with_session(
            &controller,
            session,
            text(&r, "run_id"),
            as_strs(&wanted).as_deref(),
            float(get(&r, "ttl")),
            float(get(&r, "now")),
        )
        .expect("a valid request");
        assert_eq!(canonical_json(&issued.grant), text(&r, "canonical_grant"));
        assert_eq!(issued.grant_signature, text(&r, "grant_signature"));
        assert_eq!(issued.session_private, text(&r, "session_private"));
        // The bundle a runner hands on keeps Python's key order, and reads back whole.
        let bundle = issued.to_value();
        let Value::Object(fields) = &bundle else {
            panic!("a bundle is an object")
        };
        assert_eq!(
            fields.keys().cloned().collect::<Vec<_>>(),
            strings(get(&r, "bundle_keys"))
        );
        let back = IssuedGrant::from_value(&bundle).expect("its own bundle");
        assert_eq!(back.grant_signature, issued.grant_signature);
        assert_eq!(canonical_json(&back.grant), canonical_json(&issued.grant));
    }
}
