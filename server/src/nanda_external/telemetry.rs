//! What Oasis itself observes about each task it sends to an external A2A agent.
//!
//! `telemetry/agent_request.rs` records "every hop that sends a request to an agent"; this path
//! is one more hop, so a task to a connected peer counts in the same per-agent request metrics
//! (`nasiko.agent.inflight`, `nasiko.agent.request.duration`, `nasiko.agent.requests`) and gets
//! one client span, `nanda.external.task`.
//!
//! The span carries identifiers and outcomes only. It never records the task text, the answer,
//! the peer's context id, the card body or any credential: message content in traces is T7 in
//! `docs/THREAT_MODEL.md`, and these are a member's messages to a third party.
//!
//! The span is a root. The `request` span it is created under adopted whatever `traceparent`
//! the caller sent, and a caller-chosen trace id must not decide which trace this span joins
//! (T20). The gateway's tool spans detach for the same reason (`mcp/handlers/gateway.rs`).
//! Nothing here sends a `traceparent` to the peer.
//!
//! A caller that disconnects drops the handler future: the metric guard then records
//! `cancelled`, and the span ends without an outcome.
use axum::http::StatusCode;
use tracing::{Span, field::Empty};
use uuid::Uuid;

use crate::telemetry::agent_request::RequestOutcome;

/// Span attribute: how the task ended, from Oasis's point of view.
pub(super) const OUTCOME: &str = "nanda.external.outcome";
/// Span attribute: the stable error code the API returned (never free text).
pub(super) const ERROR_CODE: &str = "nanda.external.error_code";

/// Open the span for one task to external agent `agent_id`, as a root.
pub(super) fn task_span(agent_id: Uuid) -> Span {
    let span = tracing::info_span!(
        "nanda.external.task",
        otel.kind = "client",
        otel.status_code = Empty,
        gen_ai.operation.name = "invoke_agent",
        // `agent.id` is the attribute the agent trace search reads
        // (`observability/src/provider.rs`, `agent_query`).
        agent.id = %agent_id,
        nasiko.agent.id = %agent_id,
        // The operator-approved endpoint's host and port, recorded once the binding is read.
        server.address = Empty,
        server.port = Empty,
        http.response.status_code = Empty,
        nanda.external.outcome = Empty,
        nanda.external.error_code = Empty,
        nanda.external.result_kind = Empty,
        // The peer's task id lets an operator match this span to the peer's own record.
        // `wire.rs` bounds it (256 chars, no control characters) and rejects it if it
        // reflects the peer credential.
        gen_ai.response.id = Empty,
    );
    use tracing_opentelemetry::OpenTelemetrySpanExt as _;
    span.set_parent(opentelemetry::Context::new());
    span
}

/// Record the approved endpoint on the current task span.
pub(super) fn record_endpoint(endpoint: &reqwest::Url) {
    let span = Span::current();
    if let Some(host) = endpoint.host_str() {
        span.record("server.address", host);
    }
    if let Some(port) = endpoint.port_or_known_default() {
        span.record("server.port", i64::from(port));
    }
}

/// The metric outcome of a finished exchange with the peer. A peer that answers counts as
/// `ok`; any error, including one Oasis raised after contacting the peer, counts as `error`.
/// A caller that goes away first leaves the guard at `cancelled`.
pub(super) fn request_outcome<T, E>(result: &Result<T, E>) -> RequestOutcome {
    RequestOutcome::from_success(result.is_ok())
}

/// What the span records for a finished task: `ok`, or the API's error code and status.
pub(super) struct Finished<'a> {
    pub status: StatusCode,
    pub error_code: Option<&'static str>,
    pub result_kind: Option<&'static str>,
    pub task_id: Option<&'a str>,
}

/// Write the task's result onto its span.
pub(super) fn record_finished(span: &Span, finished: &Finished<'_>) {
    span.record(
        "http.response.status_code",
        i64::from(finished.status.as_u16()),
    );
    match finished.error_code {
        None => {
            span.record(OUTCOME, "ok");
        }
        Some(code) => {
            span.record(OUTCOME, "error");
            span.record(ERROR_CODE, code);
            span.record("otel.status_code", "ERROR");
        }
    }
    if let Some(kind) = finished.result_kind {
        span.record("nanda.external.result_kind", kind);
    }
    if let Some(id) = finished.task_id {
        span.record("gen_ai.response.id", id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::sync::{Arc, Mutex};
    use tracing::field::{Field, Visit};
    use tracing::span::{Attributes, Id, Record};
    use tracing_subscriber::{Registry, layer::Context, layer::Layer, prelude::*};

    /// Every field value recorded on any span, as text, keyed by field name.
    #[derive(Clone, Default)]
    struct Captured(Arc<Mutex<BTreeMap<String, String>>>);

    impl Visit for Captured {
        fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
            self.0
                .lock()
                .unwrap()
                .insert(field.name().to_string(), format!("{value:?}"));
        }
        fn record_str(&mut self, field: &Field, value: &str) {
            self.0
                .lock()
                .unwrap()
                .insert(field.name().to_string(), value.to_string());
        }
    }

    impl<S: tracing::Subscriber> Layer<S> for Captured {
        fn on_new_span(&self, attrs: &Attributes<'_>, _: &Id, _: Context<'_, S>) {
            attrs.record(&mut self.clone());
        }
        fn on_record(&self, _: &Id, values: &Record<'_>, _: Context<'_, S>) {
            values.record(&mut self.clone());
        }
    }

    fn capture(f: impl FnOnce()) -> BTreeMap<String, String> {
        let captured = Captured::default();
        let subscriber = Registry::default()
            .with(tracing_opentelemetry::layer())
            .with(captured.clone());
        tracing::subscriber::with_default(subscriber, f);
        captured.0.lock().unwrap().clone()
    }

    const AGENT: &str = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0";

    #[test]
    fn success_records_identifiers_and_outcome_only() {
        let fields = capture(|| {
            let span = task_span(AGENT.parse().unwrap());
            span.in_scope(|| record_endpoint(&"https://peer.example:8443/a2a/v1".parse().unwrap()));
            record_finished(
                &span,
                &Finished {
                    status: StatusCode::OK,
                    error_code: None,
                    result_kind: Some("task"),
                    task_id: Some("t-1"),
                },
            );
        });
        assert_eq!(fields["agent.id"], AGENT);
        assert_eq!(fields["nasiko.agent.id"], AGENT);
        assert_eq!(fields["server.address"], "peer.example");
        assert_eq!(fields["server.port"], "8443");
        assert_eq!(fields[OUTCOME], "ok");
        assert_eq!(fields["nanda.external.result_kind"], "task");
        assert_eq!(fields["gen_ai.response.id"], "t-1");
        assert_eq!(fields["http.response.status_code"], "200");
        assert!(!fields.contains_key(ERROR_CODE));
        assert!(!fields.contains_key("otel.status_code"));
    }

    #[test]
    fn failure_records_the_stable_code_and_marks_the_span_as_an_error() {
        let fields = capture(|| {
            let span = task_span(AGENT.parse().unwrap());
            record_finished(
                &span,
                &Finished {
                    status: StatusCode::BAD_GATEWAY,
                    error_code: Some("a2a_task_failed"),
                    result_kind: None,
                    task_id: None,
                },
            );
        });
        assert_eq!(fields[OUTCOME], "error");
        assert_eq!(fields[ERROR_CODE], "a2a_task_failed");
        assert_eq!(fields["otel.status_code"], "ERROR");
        assert_eq!(fields["http.response.status_code"], "502");
    }

    #[test]
    fn the_span_declares_no_content_fields() {
        // Every field the span can ever carry is declared at its callsite.
        let mut declared: Vec<&str> = Vec::new();
        tracing::subscriber::with_default(Registry::default(), || {
            let span = task_span(AGENT.parse().unwrap());
            if let Some(meta) = span.metadata() {
                declared = meta.fields().iter().map(|f| f.name()).collect();
            }
        });
        assert!(declared.contains(&"agent.id"), "the span must be created");
        for name in &declared {
            for banned in [
                "input", "output", "message", "text", "content", "context", "token", "card",
            ] {
                assert!(
                    !name.contains(banned),
                    "span field `{name}` could carry content or credentials"
                );
            }
        }
    }

    #[test]
    fn metric_outcome_follows_the_exchange_result() {
        assert_eq!(request_outcome::<(), ()>(&Ok(())), RequestOutcome::Ok);
        assert_eq!(request_outcome::<(), ()>(&Err(())), RequestOutcome::Error);
    }
}
