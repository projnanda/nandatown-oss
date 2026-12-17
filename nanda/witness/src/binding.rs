//! Whether a rating is bound to a call that a trusted proxy witnessed.
//!
//! Goal (SPEC.md, "Binding an outcome report"): a consumer counts a rating as bound only if a
//! proxy that the consumer trusts signed a witness of a finished interaction between the
//! rating's signer, as caller, and the rated subject, and the rating names that witness exactly.
//! Every identity is a signing key. Each [`Failure`] is one row of the SPEC's rule table, and
//! `tests/vectors/binding/` holds one case per attack.

use std::collections::{BTreeMap, BTreeSet};

use crate::json::Value;
use crate::record::{chain_hash, check_record, public_key_from_did_key};

/// One broken rule. [`Failure::code`] gives the code the SPEC and the vectors use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    ReportInvalid,
    WitnessInvalid,
    ReportType,
    WitnessType,
    WitnessMethod,
    WitnessUntrusted,
    CallerMissing,
    CallerMismatch,
    ReporterIsWitness,
    WitnessHashMismatch,
    InteractionMismatch,
    SubjectMismatch,
    CapabilityMismatch,
    ReportResultUnknown,
    InteractionIncomplete,
    ResultContradictsWitness,
    ReportBeforeWitness,
}

impl Failure {
    /// The stable code, as in the SPEC rule table.
    pub fn code(self) -> &'static str {
        match self {
            Failure::ReportInvalid => "report_invalid",
            Failure::WitnessInvalid => "witness_invalid",
            Failure::ReportType => "report_type",
            Failure::WitnessType => "witness_type",
            Failure::WitnessMethod => "witness_method",
            Failure::WitnessUntrusted => "witness_untrusted",
            Failure::CallerMissing => "caller_missing",
            Failure::CallerMismatch => "caller_mismatch",
            Failure::ReporterIsWitness => "reporter_is_witness",
            Failure::WitnessHashMismatch => "witness_hash_mismatch",
            Failure::InteractionMismatch => "interaction_mismatch",
            Failure::SubjectMismatch => "subject_mismatch",
            Failure::CapabilityMismatch => "capability_mismatch",
            Failure::ReportResultUnknown => "report_result_unknown",
            Failure::InteractionIncomplete => "interaction_incomplete",
            Failure::ResultContradictsWitness => "result_contradicts_witness",
            Failure::ReportBeforeWitness => "report_before_witness",
        }
    }
}

const RESULTS: [&str; 4] = ["fulfilled", "failed", "unreachable", "inconclusive"];
const FINISHED_RESULTS: [&str; 2] = ["fulfilled", "failed"];

fn field<'a>(record: &'a Value, section: &str, name: &str) -> Option<&'a Value> {
    match record.get(section) {
        Some(value @ Value::Object(_)) => value.get(name),
        _ => None,
    }
}

fn text<'a>(record: &'a Value, section: &str, name: &str) -> Option<&'a str> {
    field(record, section, name).and_then(Value::as_str)
}

/// A schema timestamp (`YYYY-MM-DDTHH:MM:SS[.mmm]Z`, a real calendar date) as a sortable
/// tuple, or `None` for any other form.
fn timestamp(value: Option<&str>) -> Option<(u32, u32, u32, u32, u32, u32, u32)> {
    let s = value?.as_bytes();
    let digits = |range: std::ops::Range<usize>| -> Option<u32> {
        let part = s.get(range)?;
        if !part.iter().all(u8::is_ascii_digit) {
            return None;
        }
        std::str::from_utf8(part).ok()?.parse().ok()
    };
    let millis = match s.len() {
        20 => 0,
        24 if s[19] == b'.' => digits(20..23)?,
        _ => return None,
    };
    if s[4] != b'-' || s[7] != b'-' || s[10] != b'T' || s[13] != b':' || s[16] != b':' {
        return None;
    }
    if *s.last()? != b'Z' {
        return None;
    }
    let (year, month, day) = (digits(0..4)?, digits(5..7)?, digits(8..10)?);
    let (hour, minute, second) = (digits(11..13)?, digits(14..16)?, digits(17..19)?);
    if year == 0 {
        return None;
    }
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    if day == 0 || day > days_in_month || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    Some((year, month, day, hour, minute, second, millis))
}

/// The failure codes for `report` against `witness`. Empty means bound; bound does not mean
/// the rating is true. `trusted_proxies` holds the did:key of each proxy the consumer trusts;
/// an empty set binds nothing. Never panics.
pub fn check_outcome_report(
    report: &Value,
    witness: &Value,
    trusted_proxies: &BTreeSet<String>,
) -> Vec<Failure> {
    let report_is_object = matches!(report, Value::Object(_));
    if !report_is_object || !matches!(witness, Value::Object(_)) {
        return vec![if report_is_object {
            Failure::WitnessInvalid
        } else {
            Failure::ReportInvalid
        }];
    }
    let mut failures = Vec::new();
    if !check_record(report).is_empty() {
        failures.push(Failure::ReportInvalid);
    }
    if !check_record(witness).is_empty() {
        failures.push(Failure::WitnessInvalid);
    }
    if report.get("type").and_then(Value::as_str) != Some("outcome_report") {
        failures.push(Failure::ReportType);
    }
    if witness.get("type").and_then(Value::as_str) != Some("interaction_witness") {
        failures.push(Failure::WitnessType);
    }
    if text(witness, "observation", "method") != Some("proxy_witness") {
        failures.push(Failure::WitnessMethod);
    }

    let witness_key = field(witness, "observer", "key_id");
    let report_key = field(report, "observer", "key_id");
    if !witness_key
        .and_then(Value::as_str)
        .is_some_and(|key| trusted_proxies.contains(key))
    {
        failures.push(Failure::WitnessUntrusted);
    }
    match text(witness, "interaction", "caller") {
        Some(caller) if public_key_from_did_key(caller).is_ok() => {
            if report_key.and_then(Value::as_str) != Some(caller) {
                failures.push(Failure::CallerMismatch);
            }
        }
        _ => failures.push(Failure::CallerMissing),
    }
    if report_key.and_then(Value::as_str).is_none() || report_key == witness_key {
        failures.push(Failure::ReporterIsWitness);
    }

    let named_witness = text(report, "interaction", "witness");
    if named_witness.is_none() || named_witness.map(str::to_string) != chain_hash(witness) {
        failures.push(Failure::WitnessHashMismatch);
    }
    let reference = text(report, "interaction", "ref");
    if reference.is_none() || reference != text(witness, "interaction", "ref") {
        failures.push(Failure::InteractionMismatch);
    }

    // Compared as strings only: a null or a number never equals anything, and a field the
    // witness does not have must be absent (not null) in the rating.
    let subject_id = text(witness, "subject", "id");
    let same_optional = |name: &str| match field(witness, "subject", name) {
        None => field(report, "subject", name).is_none(),
        Some(value) => value.as_str().is_some() && value.as_str() == text(report, "subject", name),
    };
    if subject_id.is_none()
        || text(report, "subject", "id") != subject_id
        || !same_optional("card_hash")
        || !same_optional("deployment_id")
    {
        // A rating names the subject, deployment and card the proxy saw, and no other.
        failures.push(Failure::SubjectMismatch);
    }

    let capability = text(witness, "claim", "capability");
    if capability.is_none()
        || field(report, "claim", "capability") != field(witness, "claim", "capability")
    {
        failures.push(Failure::CapabilityMismatch);
    }

    let report_result = text(report, "observation", "result");
    let witness_result = text(witness, "observation", "result");
    if !report_result.is_some_and(|r| RESULTS.contains(&r)) {
        failures.push(Failure::ReportResultUnknown);
    }
    if !witness_result.is_some_and(|r| FINISHED_RESULTS.contains(&r)) {
        failures.push(Failure::InteractionIncomplete);
    } else if witness_result == Some("failed") && report_result == Some("fulfilled") {
        failures.push(Failure::ResultContradictsWitness);
    }

    let witness_time = timestamp(text(witness, "observation", "observed_at"));
    let report_time = timestamp(text(report, "observation", "observed_at"));
    match (witness_time, report_time) {
        (Some(w), Some(r)) if r >= w => {}
        _ => failures.push(Failure::ReportBeforeWitness),
    }
    failures
}

/// The bound ratings, at most one per witness, in the order first seen.
///
/// A rating sent more than once (the same signed bytes) counts once. If a caller signs two
/// different ratings for one witness, neither is bound. Malformed records are skipped.
pub fn bound_reports<'a>(
    reports: &'a [Value],
    witnesses: &[Value],
    trusted_proxies: &BTreeSet<String>,
) -> Vec<&'a Value> {
    let mut by_hash: BTreeMap<String, &Value> = BTreeMap::new();
    for witness in witnesses {
        if let Some(hash) = chain_hash(witness) {
            by_hash.entry(hash).or_insert(witness);
        }
    }
    // Witness hashes in the order first named by a valid rating, and per witness the
    // distinct valid ratings (by their own hash).
    let mut order: Vec<String> = Vec::new();
    let mut groups: BTreeMap<String, BTreeMap<String, &'a Value>> = BTreeMap::new();
    for report in reports {
        let Some(report_hash) = chain_hash(report) else {
            continue;
        };
        let Some(named) = text(report, "interaction", "witness") else {
            continue;
        };
        let Some(witness) = by_hash.get(named) else {
            continue;
        };
        if !check_outcome_report(report, witness, trusted_proxies).is_empty() {
            continue;
        }
        let group = groups.entry(named.to_string()).or_insert_with(|| {
            order.push(named.to_string());
            BTreeMap::new()
        });
        group.entry(report_hash).or_insert(report);
    }
    order
        .iter()
        .filter_map(|hash| {
            let group = &groups[hash];
            (group.len() == 1).then(|| *group.values().next().expect("one rating"))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_the_schema_timestamp_form() {
        let ok = |s| timestamp(Some(s)).is_some();
        assert!(ok("2026-12-01T10:00:00Z"));
        assert!(ok("2026-12-01T10:00:00.123Z"));
        assert!(ok("2024-02-29T00:00:00Z"));
        for bad in [
            "2026-12-01T10:00:00",
            "2026-12-01",
            "2026-12-01T10:00:00.000001Z",
            "2026-12-01T15:30:00+05:30",
            "2026-12-01T23:59:60Z",
            "2026-02-29T00:00:00Z",
            "2100-02-29T00:00:00Z",
            "2026-13-01T00:00:00Z",
            "2026-00-01T00:00:00Z",
            "2026-04-31T00:00:00Z",
            "2026-12-01T24:00:00Z",
            "2026-12-01 10:00:00Z",
            "2026-12-01T10:00:00.12Z",
            "2026-12-01T10:00:0aZ",
            "2026-12-01T10:00:00.1234",
            "20261201T10:00:00Z.",
        ] {
            assert!(!ok(bad), "{bad}");
        }
        assert!(timestamp(None).is_none());
        assert!(
            timestamp(Some("2000-02-29T00:00:00Z")) < timestamp(Some("2000-03-01T00:00:00.001Z"))
        );
    }

    #[test]
    fn codes_are_unique() {
        let all = [
            Failure::ReportInvalid,
            Failure::WitnessInvalid,
            Failure::ReportType,
            Failure::WitnessType,
            Failure::WitnessMethod,
            Failure::WitnessUntrusted,
            Failure::CallerMissing,
            Failure::CallerMismatch,
            Failure::ReporterIsWitness,
            Failure::WitnessHashMismatch,
            Failure::InteractionMismatch,
            Failure::SubjectMismatch,
            Failure::CapabilityMismatch,
            Failure::ReportResultUnknown,
            Failure::InteractionIncomplete,
            Failure::ResultContradictsWitness,
            Failure::ReportBeforeWitness,
        ];
        let codes: BTreeSet<_> = all.iter().map(|f| f.code()).collect();
        assert_eq!(codes.len(), all.len());
    }

    #[test]
    fn non_objects_are_invalid_not_a_panic() {
        let trusted = BTreeSet::new();
        let object = Value::Object(Default::default());
        assert_eq!(
            check_outcome_report(&Value::Null, &object, &trusted),
            vec![Failure::ReportInvalid]
        );
        assert_eq!(
            check_outcome_report(&object, &Value::Int(1), &trusted),
            vec![Failure::WitnessInvalid]
        );
    }

    #[test]
    fn year_zero_is_not_a_date() {
        assert!(timestamp(Some("0000-01-01T00:00:00Z")).is_none());
        assert!(timestamp(Some("0001-01-01T00:00:00Z")).is_some());
    }

    #[test]
    fn many_junk_witnesses_and_reports_stay_fast() {
        let junk = |i: i64| {
            let mut map = BTreeMap::new();
            map.insert("n".to_string(), Value::Int(i));
            Value::Object(map)
        };
        let witnesses: Vec<Value> = (0..40_000).map(junk).collect();
        let reports: Vec<Value> = (0..40_000).map(junk).collect();
        let start = std::time::Instant::now();
        assert!(bound_reports(&reports, &witnesses, &BTreeSet::new()).is_empty());
        assert!(start.elapsed().as_secs() < 5, "{:?}", start.elapsed());
    }
}
