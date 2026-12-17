//! The shared vectors from `dhritimandas/agent-evidence-schema`, copied into `tests/vectors/`
//! (see its README). The Python reference passes the same files, so passing them here means the
//! two implementations agree on bytes, signatures and binding results.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use nanda_witness::{
    Error, Value, bound_reports, canonical, check_outcome_report, did_key_from_public_key, parse,
    sign_record, verify_record,
};
use ring::signature::Ed25519KeyPair;

fn dir(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/vectors")
        .join(name)
}

fn read(path: &Path) -> serde_json::Value {
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

fn cases(name: &str) -> Vec<(String, serde_json::Value)> {
    let mut paths: Vec<_> = fs::read_dir(dir(name))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.file_name().unwrap() != "keys.json")
        .collect();
    paths.sort();
    paths
        .iter()
        .map(|path| {
            let stem = path.file_stem().unwrap().to_string_lossy().into_owned();
            (stem, read(path))
        })
        .collect()
}

/// The vector JSON as a [`Value`], shape for shape. Vector records hold no floats.
fn value(json: &serde_json::Value) -> Value {
    match json {
        serde_json::Value::Null => Value::Null,
        serde_json::Value::Bool(b) => Value::Bool(*b),
        serde_json::Value::Number(n) => Value::Int(n.as_i64().expect("integer")),
        serde_json::Value::String(s) => Value::String(s.clone()),
        serde_json::Value::Array(items) => Value::Array(items.iter().map(value).collect()),
        serde_json::Value::Object(map) => {
            Value::Object(map.iter().map(|(k, v)| (k.clone(), value(v))).collect())
        }
    }
}

fn key_pair(keys: &serde_json::Value, name: &str) -> Ed25519KeyPair {
    let key = keys["keys"]
        .as_array()
        .unwrap()
        .iter()
        .find(|key| key["name"] == name)
        .unwrap();
    let seed = hex::decode(key["seed_hex"].as_str().unwrap()).unwrap();
    let pair = Ed25519KeyPair::from_seed_unchecked(&seed).unwrap();
    let public: [u8; 32] = ring::signature::KeyPair::public_key(&pair)
        .as_ref()
        .try_into()
        .unwrap();
    assert_eq!(
        did_key_from_public_key(&public),
        key["did_key"].as_str().unwrap()
    );
    pair
}

#[test]
fn record_cases() {
    let keys = read(&dir("keys.json"));
    let all = cases("cases");
    assert!(all.len() >= 6, "vectors missing");
    for (name, case) in all {
        let input = case["input"].as_str().unwrap();
        let parsed = parse(input);
        match case["expect"].as_str().unwrap() {
            "accept" => {
                let record = parsed.unwrap_or_else(|e| panic!("{name}: {e}"));
                let Value::Object(mut unsigned) = record.clone() else {
                    panic!("{name}")
                };
                unsigned.remove("signature");
                let bytes = canonical(&Value::Object(unsigned.clone()));
                assert_eq!(hex::encode(&bytes), case["canonical_hex"], "{name}");
                let pair = key_pair(&keys, case["key"].as_str().unwrap());
                let signed = sign_record(&Value::Object(unsigned), &pair).unwrap();
                assert_eq!(
                    signed.get("signature").and_then(Value::as_str),
                    case["signature"].as_str(),
                    "{name}"
                );
                let public: [u8; 32] = ring::signature::KeyPair::public_key(&pair)
                    .as_ref()
                    .try_into()
                    .unwrap();
                assert!(verify_record(&signed, &public), "{name}");
            }
            "reject" => {
                let reason = case["reason"].as_str().unwrap();
                match (case["reject_at"].as_str().unwrap(), reason) {
                    // This crate rejects non-ASCII keys while parsing, before any schema check.
                    ("parse" | "schema", "non_ascii_key") => {
                        assert!(matches!(parsed, Err(Error::NonAsciiKey(_))), "{name}")
                    }
                    ("parse", "float") => {
                        assert!(matches!(parsed, Err(Error::Float(_))), "{name}")
                    }
                    ("parse", "duplicate_key") => {
                        assert!(matches!(parsed, Err(Error::DuplicateKey(_))), "{name}")
                    }
                    ("parse", "non_nfc") => {
                        assert!(matches!(parsed, Err(Error::NotNfc(_))), "{name}")
                    }
                    // JSON Schema is not part of this crate; the record parses and the schema
                    // must reject it.
                    ("schema", _) => assert!(parsed.is_ok(), "{name}"),
                    (at, reason) => panic!("{name}: unknown rejection {at}/{reason}"),
                }
            }
            other => panic!("{name}: unknown expect {other}"),
        }
    }
}

#[test]
fn binding_cases() {
    let all = cases("binding");
    assert_eq!(all.len(), 33, "one vector per rule or attack");
    for (name, case) in all {
        let trusted: BTreeSet<String> = case["trusted_proxies"]
            .as_array()
            .unwrap()
            .iter()
            .map(|k| k.as_str().unwrap().to_string())
            .collect();
        match case["kind"].as_str().unwrap() {
            "check" => {
                let codes: Vec<&str> = check_outcome_report(
                    &value(&case["report"]),
                    &value(&case["witness"]),
                    &trusted,
                )
                .into_iter()
                .map(|f| f.code())
                .collect();
                if case["expect"]["bound"].as_bool().unwrap() {
                    assert!(codes.is_empty(), "{name}: {codes:?}");
                } else {
                    let code = case["expect"]["includes"].as_str().unwrap();
                    assert!(codes.contains(&code), "{name}: {codes:?} lacks {code}");
                }
            }
            "select" => {
                let reports: Vec<Value> = case["reports"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(value)
                    .collect();
                let witnesses: Vec<Value> = case["witnesses"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(value)
                    .collect();
                let mut ids: Vec<&str> = bound_reports(&reports, &witnesses, &trusted)
                    .into_iter()
                    .map(|r| r.get("record_id").and_then(Value::as_str).unwrap())
                    .collect();
                ids.sort();
                let expected: Vec<&str> = case["expect"]["bound_record_ids"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|v| v.as_str().unwrap())
                    .collect();
                assert_eq!(ids, expected, "{name}");
            }
            other => panic!("{name}: unknown kind {other}"),
        }
    }
}

/// Mirrors the Python test of the same name: replace one field at a time with every JSON shape.
/// The check returns failure codes and never panics, and the honest rating stays bound.
#[test]
fn hostile_shapes_never_panic() {
    let case = read(&dir("binding").join("01-honest-pair.json"));
    let trusted: BTreeSet<String> =
        [case["trusted_proxies"][0].as_str().unwrap().to_string()].into();
    let honest_report = value(&case["report"]);
    let honest_witness = value(&case["witness"]);
    let shapes = [
        Value::Null,
        Value::Int(0),
        Value::Int(1 << 60),
        Value::Int(-1),
        Value::String(String::new()),
        Value::String("x".into()),
        Value::Array(vec![]),
        Value::Array(vec![Value::String("a".into())]),
        Value::Object(Default::default()),
        Value::Bool(true),
    ];
    let paths: &[&[&str]] = &[
        &["observer"],
        &["observer", "key_id"],
        &["observer", "id"],
        &["subject"],
        &["subject", "id"],
        &["subject", "card_hash"],
        &["claim"],
        &["claim", "capability"],
        &["interaction"],
        &["interaction", "ref"],
        &["observation"],
        &["observation", "observed_at"],
        &["observation", "result"],
        &["observation", "method"],
        &["signature"],
        &["type"],
    ];
    for target in ["report", "witness"] {
        for path in paths {
            for shape in &shapes {
                let mut report = honest_report.clone();
                let mut witness = honest_witness.clone();
                let root = if target == "report" {
                    &mut report
                } else {
                    &mut witness
                };
                set(root, path, shape.clone());
                assert!(
                    !check_outcome_report(&report, &witness, &trusted).is_empty(),
                    "{target} {path:?} {shape:?}"
                );
                let reports = [report, honest_report.clone()];
                let witnesses = [witness, honest_witness.clone()];
                let bound = bound_reports(&reports, &witnesses, &trusted);
                assert_eq!(bound, vec![&honest_report], "{target} {path:?} {shape:?}");
            }
        }
    }
}

fn set(root: &mut Value, path: &[&str], new: Value) {
    let Value::Object(map) = root else { panic!() };
    if path.len() == 1 {
        map.insert(path[0].to_string(), new);
    } else {
        set(map.get_mut(path[0]).unwrap(), &path[1..], new);
    }
}
