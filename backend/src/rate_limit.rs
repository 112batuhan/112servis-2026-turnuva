//! Rate limits, with `tower_governor`, one bucket per client address:
//!
//! - `api_layer()` on all of `/api` and `/auth`, staff routes included: every request
//!   there with a session cookie, even a made-up one, costs a database read before the
//!   route can turn it away. Staff come nowhere near it (the busiest staff page polls
//!   every 5 s); a WebSocket counts once, when it opens.
//! - `frontend_layer()` on the built frontend's files, much looser: they're cheap to
//!   serve and a page load fetches many of them, so it only stops a script looping on the
//!   site. A flood is for whatever sits in front of the server to stop.
//!
//! Both are far above what the site's pages send (the public teams page alone loads every
//! team's banner), and generous because many viewers may share one address (mobile
//! carriers' NAT). An empty bucket answers `general.too_many_requests` (429) with
//! `Retry-After`.
//!
//! The address is the one in `CLIENT_IP_HEADER` when that's set (Railway's edge proxy
//! writes the visitor's into `X-Real-IP`), else the connection's, which behind a proxy is
//! the proxy's for everyone. An IPv6 address counts by its /64, since one machine usually
//! holds a whole /64.

use std::{
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use axum::{
    body::Body,
    extract::ConnectInfo,
    http::{header, HeaderName, HeaderValue, Request},
    response::{IntoResponse, Response},
};
use governor::middleware::NoOpMiddleware;
use tower_governor::{
    governor::GovernorConfigBuilder, key_extractor::KeyExtractor, GovernorError, GovernorLayer,
};

use crate::error::{AppError, GeneralError};

/// How many requests an address may send at once, and how often it gets one more.
#[derive(Debug, Clone, Copy)]
struct Limit {
    burst: u32,
    refill_every: Duration,
}

// /api and /auth: 300 at once, then 10 a second.
const API: Limit = Limit {
    burst: 300,
    refill_every: Duration::from_millis(100),
};

// The frontend's files: 1000 at once, then 50 a second.
const FRONTEND: Limit = Limit {
    burst: 1000,
    refill_every: Duration::from_millis(20),
};

// How often addresses whose bucket has filled up again are forgotten.
const FORGET_EVERY: Duration = Duration::from_secs(60);

pub type Layer = GovernorLayer<ClientIp, NoOpMiddleware, Body>;

/// The layer for `/api` and `/auth`. `client_ip_header` is CLIENT_IP_HEADER.
pub fn api_layer(client_ip_header: Option<HeaderName>) -> Layer {
    layer(API, client_ip_header, "api rate limit cleanup")
}

/// The layer for the built frontend's files.
pub fn frontend_layer(client_ip_header: Option<HeaderName>) -> Layer {
    layer(FRONTEND, client_ip_header, "frontend rate limit cleanup")
}

// A layer with its own buckets (its clones share them), and the task that forgets idle
// addresses.
fn layer(limit: Limit, header: Option<HeaderName>, cleanup: &'static str) -> Layer {
    let config = Arc::new(
        GovernorConfigBuilder::default()
            .key_extractor(ClientIp { header })
            .period(limit.refill_every)
            .burst_size(limit.burst)
            .finish()
            .expect("a rate limit's burst and period are nonzero"),
    );
    let limiter = Arc::clone(config.limiter());
    crate::supervise::spawn(cleanup, move || {
        let limiter = Arc::clone(&limiter);
        async move {
            let mut every = tokio::time::interval(FORGET_EVERY);
            loop {
                every.tick().await;
                limiter.retain_recent();
                limiter.shrink_to_fit();
            }
        }
    });
    GovernorLayer::new(config).error_handler(refusal)
}

/// Keys a request by the address in `header` (the last one, for a list), or without
/// one (or with no address in it) by its connection's; an IPv6 address by its /64.
/// axum::serve in main.rs always gives the connection's address; requests without one
/// (tests calling the router directly) share one bucket.
#[derive(Debug, Clone)]
pub struct ClientIp {
    header: Option<HeaderName>,
}

impl KeyExtractor for ClientIp {
    type Key = IpAddr;

    fn extract<T>(&self, request: &Request<T>) -> Result<IpAddr, GovernorError> {
        let from_header = self
            .header
            .as_ref()
            .and_then(|name| request.headers().get(name))
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.rsplit(',').next())
            .and_then(|last| last.trim().parse::<IpAddr>().ok());
        let ip = from_header.or_else(|| {
            request
                .extensions()
                .get::<ConnectInfo<SocketAddr>>()
                .map(|ConnectInfo(addr)| addr.ip())
        });
        Ok(ip.map_or(IpAddr::from([0, 0, 0, 0]), key))
    }
}

// What an address counts as: itself for IPv4, its /64 for IPv6.
fn key(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => IpAddr::V6(Ipv6Addr::from(u128::from(v6) & !(u64::MAX as u128))),
        v4 => v4,
    }
}

// The site's own error in place of tower_governor's plain text.
fn refusal(error: GovernorError) -> Response {
    match error {
        GovernorError::TooManyRequests { wait_time, headers } => {
            let mut response = AppError::from(GeneralError::TooManyRequests).into_response();
            if let Some(headers) = headers {
                response.headers_mut().extend(headers);
            }
            // tower_governor rounds the wait down, to 0 for anything under a second.
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from(wait_time.max(1)));
            response
        }
        // ClientIp never fails, so this isn't reached.
        other => {
            tracing::error!(error = %other, "rate limit could not read the request");
            AppError::from(GeneralError::Internal).into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, routing::get, Router};
    use tower::ServiceExt;

    const BURST: u32 = API.burst;

    fn app() -> Router {
        Router::new()
            .route("/ping", get(|| async { "pong" }))
            .layer(api_layer(None))
    }

    fn request(peer: [u8; 4]) -> Request<Body> {
        let mut request = Request::get("/ping").body(Body::empty()).unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo(SocketAddr::from((peer, 4000))));
        request
    }

    fn with_header(value: Option<&str>, peer: [u8; 4]) -> Request<()> {
        let mut request = Request::get("/ping");
        if let Some(value) = value {
            request = request.header("x-real-ip", value);
        }
        let mut request = request.body(()).unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo(SocketAddr::from((peer, 4000))));
        request
    }

    #[test]
    fn the_address_comes_from_the_header_only_when_set() {
        let peer = [10, 0, 0, 1];
        let direct = ClientIp { header: None };
        let proxied = ClientIp {
            header: Some(HeaderName::from_static("x-real-ip")),
        };
        let from =
            |extractor: &ClientIp, value| extractor.extract(&with_header(value, peer)).unwrap();
        assert_eq!(from(&direct, Some("1.2.3.4")), IpAddr::from(peer));
        assert_eq!(from(&proxied, Some("1.2.3.4")), IpAddr::from([1, 2, 3, 4]));
        // A list's last entry, which the nearest proxy added.
        assert_eq!(
            from(&proxied, Some("9.9.9.9, 1.2.3.4")),
            IpAddr::from([1, 2, 3, 4])
        );
        // Without it, or with no address in it, the connection's.
        assert_eq!(from(&proxied, None), IpAddr::from(peer));
        assert_eq!(from(&proxied, Some("nonsense")), IpAddr::from(peer));
    }

    #[test]
    fn ipv6_counts_by_its_64() {
        let one: IpAddr = "2001:db8:1:2:aaaa::1".parse().unwrap();
        let two: IpAddr = "2001:db8:1:2:bbbb::9".parse().unwrap();
        let other: IpAddr = "2001:db8:1:3::1".parse().unwrap();
        assert_eq!(key(one), key(two));
        assert_ne!(key(one), key(other));
        let mapped: IpAddr = "::ffff:10.0.0.1".parse().unwrap();
        assert_eq!(key(mapped), IpAddr::from([10, 0, 0, 1]));
    }

    #[tokio::test]
    async fn an_empty_bucket_answers_429_with_retry_after() {
        let app = app();
        for _ in 0..BURST {
            let response = app.clone().oneshot(request([10, 0, 0, 1])).await.unwrap();
            assert_eq!(response.status(), StatusCode::OK);
        }
        let response = app.clone().oneshot(request([10, 0, 0, 1])).await.unwrap();
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(response.headers()[header::RETRY_AFTER], "1");
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let body = String::from_utf8_lossy(&body);
        assert!(body.contains("\"code\":\"too_many_requests\""), "{body}");
        // Another address has its own bucket.
        let response = app.oneshot(request([10, 0, 0, 2])).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    // Served as main.rs serves it, the connection's address reaches the limit.
    #[tokio::test]
    async fn a_served_app_knows_the_address() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(
                listener,
                app().into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap();
        });
        let client = reqwest::Client::new();
        let url = format!("http://{addr}/ping");
        let mut statuses = Vec::new();
        for _ in 0..=BURST {
            statuses.push(client.get(&url).send().await.unwrap().status().as_u16());
        }
        assert!(statuses[..BURST as usize].iter().all(|&s| s == 200));
        assert_eq!(statuses.last(), Some(&429));
    }
}
