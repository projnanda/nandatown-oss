//! What Oasis itself records about a task it sends to a connected external A2A agent
//! (`server/src/nanda_external/telemetry.rs`). An external task is one more hop that sends a
//! request to an agent, so it must count in the same per-agent request metrics as a managed
//! agent (`server/src/telemetry/agent_request.rs`) and release its in-flight count.
//!
//! Outcomes are read from a manual metric reader installed as the global meter provider before
//! any server starts, the same way `agent_request_metrics.rs` does. The peer runs on the one
//! address a debug build may approve without TLS (`nanda_external/net.rs`), so these tests
//! need port 18916 free.
//!
//! Requires infra (Postgres, Redis, S3) like the rest of the suite:
//!   cargo test -p nasiko-server --test nanda_external_telemetry -- --test-threads=1

mod common;

use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;

use axum::Router;
use opentelemetry_sdk::error::OTelSdkResult;
use opentelemetry_sdk::metrics::{
    InstrumentKind, ManualReader, MetricResult, Pipeline, SdkMeterProvider, Temporality,
    data::{ResourceMetrics, Sum},
    reader::MetricReader,
};
use serde_json::{Value, json};
use serial_test::serial;
use uuid::Uuid;

/// Shares one `ManualReader` between the global provider and the tests that collect from it.
#[derive(Debug, Clone)]
struct SharedReader(Arc<ManualReader>);

impl MetricReader for SharedReader {
    fn register_pipeline(&self, pipeline: Weak<Pipeline>) {
        self.0.register_pipeline(pipeline)
    }
    fn collect(&self, rm: &mut ResourceMetrics) -> MetricResult<()> {
        self.0.collect(rm)
    }
    fn force_flush(&self) -> OTelSdkResult {
        self.0.force_flush()
    }
    fn shutdown(&self) -> OTelSdkResult {
        self.0.shutdown()
    }
    fn temporality(&self, kind: InstrumentKind) -> Temporality {
        self.0.temporality(kind)
    }
}

fn metric_reader() -> &'static SharedReader {
    static READER: OnceLock<SharedReader> = OnceLock::new();
    READER.get_or_init(|| {
        let reader = SharedReader(Arc::new(ManualReader::builder().build()));
        let provider = SdkMeterProvider::builder()
            .with_reader(reader.clone())
            .build();
        opentelemetry::global::set_meter_provider(provider);
        reader
    })
}

async fn start_server() -> common::TestServer {
    metric_reader();
    common::TestServer::start().await
}

/// Cumulative `nasiko.agent.requests` for `agent_id` with the given outcome.
fn requests_with_outcome(agent_id: Uuid, outcome: &str) -> u64 {
    let mut rm = ResourceMetrics {
        resource: opentelemetry_sdk::Resource::builder_empty().build(),
        scope_metrics: Vec::new(),
    };
    metric_reader().collect(&mut rm).expect("collect metrics");
    let agent = agent_id.to_string();
    rm.scope_metrics
        .iter()
        .flat_map(|scope| scope.metrics.iter())
        .filter(|metric| metric.name == "nasiko.agent.requests")
        .filter_map(|metric| metric.data.as_any().downcast_ref::<Sum<u64>>())
        .flat_map(|sum| sum.data_points.iter())
        .filter(|point| {
            let has = |key: &str, value: &str| {
                point
                    .attributes
                    .iter()
                    .any(|kv| kv.key.as_str() == key && kv.value.as_str() == value)
            };
            has("nasiko.agent.id", &agent) && has("outcome", outcome)
        })
        .map(|point| point.value)
        .sum()
}

/// Polls until the agent has nothing in flight; panics with the last count on timeout.
async fn wait_for_no_inflight(server: &common::TestServer, agent_id: Uuid) {
    let inflight = || {
        server
            .genai_metrics
            .agent_inflight_now(&agent_id.to_string())
    };
    for _ in 0..100 {
        if inflight() == 0 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!(
        "agent {agent_id} still has {} request(s) in flight",
        inflight()
    );
}

async fn seed_user(server: &common::TestServer, user_id: Uuid) {
    sqlx::query("INSERT INTO users (id, username, email) VALUES ($1, $2, $3)")
        .bind(user_id)
        .bind(format!("user_{}", &user_id.to_string()[..8]))
        .bind(format!("user_{}@test.example", &user_id.to_string()[..8]))
        .execute(&server.db)
        .await
        .expect("seed_user");
}

/// The one peer address debug builds may approve without TLS (`nanda_external/net.rs`).
const PEER: &str = "127.0.0.1:18916";
const PEER_CARD: &str = "http://127.0.0.1:18916/.well-known/agent-card.json";
const PEER_RPC: &str = "http://127.0.0.1:18916/a2a/v1";

/// A connected external agent: a catalog row plus its binding to the approved peer.
async fn seed_external_agent(server: &common::TestServer, owner_id: Uuid) -> Uuid {
    // SAFETY: these tests run serially (#[serial]); nothing reads the env concurrently.
    unsafe {
        std::env::set_var(
            "NANDA_EXTERNAL_A2A_TARGETS",
            json!([{"card_url": PEER_CARD, "endpoint": PEER_RPC}]).to_string(),
        );
    }
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO agents (owner_id,name,display_name) VALUES ($1,'external-peer','Peer') RETURNING id",
    )
    .bind(owner_id)
    .fetch_one(&server.db)
    .await
    .expect("seed external agent");
    sqlx::query(
        "INSERT INTO nanda_external_connections (agent_id,owner_id,card_url,endpoint,auth_mode)
         VALUES ($1,$2,$3,$4,'none')",
    )
    .bind(id)
    .bind(owner_id)
    .bind(PEER_CARD)
    .bind(PEER_RPC)
    .execute(&server.db)
    .await
    .expect("seed external binding");
    id
}

/// An A2A 1.0 peer on the fixture address that answers `SendMessage` with a task in `state`.
async fn start_external_peer(state: &'static str) -> tokio::task::JoinHandle<()> {
    let card = json!({
        "name": "External peer", "description": "Fixture", "version": "1",
        "supportedInterfaces": [{"protocolBinding": "JSONRPC", "protocolVersion": "1.0", "url": PEER_RPC}],
        "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain"],
        "capabilities": {}, "skills": []
    });
    let app = Router::new()
        .route(
            "/.well-known/agent-card.json",
            axum::routing::get(move || {
                let card = card.clone();
                async move { axum::Json(card) }
            }),
        )
        .route(
            "/a2a/v1",
            axum::routing::post(move |axum::Json(req): axum::Json<Value>| async move {
                let mut task = json!({
                    "id": "peer-task", "contextId": "peer-context",
                    "status": {"state": state}
                });
                if state == "TASK_STATE_COMPLETED" {
                    task["artifacts"] = json!([{"parts": [{"text": "done"}]}]);
                }
                axum::Json(json!({"jsonrpc": "2.0", "id": req["id"], "result": {"task": task}}))
            }),
        );
    let listener = tokio::net::TcpListener::bind(PEER)
        .await
        .expect("the external fixture port 18916 must be free");
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    })
}

async fn send_external_task(
    server: &common::TestServer,
    owner_id: Uuid,
    agent_id: Uuid,
) -> reqwest::Response {
    common::as_member(
        server
            .client
            .post(server.url(&format!("/api/nanda/external-agents/{agent_id}/tasks")))
            .json(&json!({"text": "hello"})),
        &owner_id.to_string(),
        "metrics-tester",
    )
    .send()
    .await
    .expect("external task request")
}

/// A task to a connected external agent is one more hop that sends a request to an agent:
/// it must count in the same per-agent metrics as a managed agent, and release its count.
#[tokio::test]
#[serial]
async fn an_external_agent_task_is_counted_ok_and_released() {
    let server = start_server().await;
    let owner_id = Uuid::new_v4();
    seed_user(&server, owner_id).await;
    let agent_id = seed_external_agent(&server, owner_id).await;
    let peer = start_external_peer("TASK_STATE_COMPLETED").await;

    let resp = send_external_task(&server, owner_id, agent_id).await;
    let status = resp.status();
    let body: Value = resp.json().await.unwrap();
    peer.abort();
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["text"], "done");
    wait_for_no_inflight(&server, agent_id).await;
    assert_eq!(requests_with_outcome(agent_id, "ok"), 1);
    assert_eq!(requests_with_outcome(agent_id, "error"), 0);
    server.cleanup().await;
}

#[tokio::test]
#[serial]
async fn an_external_task_the_peer_fails_is_counted_as_an_error() {
    let server = start_server().await;
    let owner_id = Uuid::new_v4();
    seed_user(&server, owner_id).await;
    let agent_id = seed_external_agent(&server, owner_id).await;
    let peer = start_external_peer("TASK_STATE_FAILED").await;

    let resp = send_external_task(&server, owner_id, agent_id).await;
    let status = resp.status();
    let body: Value = resp.json().await.unwrap();
    peer.abort();
    assert_eq!(status, 502, "{body}");
    assert_eq!(body["error"], "a2a_task_failed");
    wait_for_no_inflight(&server, agent_id).await;
    assert_eq!(requests_with_outcome(agent_id, "error"), 1);
    assert_eq!(requests_with_outcome(agent_id, "ok"), 0);
    server.cleanup().await;
}

/// An unreachable peer is the availability signal operators most need: it must count as an
/// error for that agent, not vanish because the task never started.
#[tokio::test]
#[serial]
async fn an_unreachable_external_peer_is_counted_as_an_error() {
    let server = start_server().await;
    let owner_id = Uuid::new_v4();
    seed_user(&server, owner_id).await;
    let agent_id = seed_external_agent(&server, owner_id).await;

    let resp = send_external_task(&server, owner_id, agent_id).await;
    assert!(resp.status().is_server_error() || resp.status().is_client_error());
    wait_for_no_inflight(&server, agent_id).await;
    assert_eq!(requests_with_outcome(agent_id, "error"), 1);
    server.cleanup().await;
}

/// A request rejected before Oasis contacts the peer (here: another member's connection) is
/// not a request to the agent and must not be counted against it.
#[tokio::test]
#[serial]
async fn a_task_refused_before_contacting_the_peer_is_not_counted() {
    let server = start_server().await;
    let owner_id = Uuid::new_v4();
    let stranger = Uuid::new_v4();
    seed_user(&server, owner_id).await;
    seed_user(&server, stranger).await;
    let agent_id = seed_external_agent(&server, owner_id).await;

    let resp = send_external_task(&server, stranger, agent_id).await;
    assert_eq!(resp.status(), 404);
    assert_eq!(requests_with_outcome(agent_id, "ok"), 0);
    assert_eq!(requests_with_outcome(agent_id, "error"), 0);
    assert_eq!(requests_with_outcome(agent_id, "cancelled"), 0);
    server.cleanup().await;
}
