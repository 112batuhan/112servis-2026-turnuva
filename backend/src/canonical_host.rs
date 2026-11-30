// Sends requests for the other "www." spelling of FRONTEND_URL's host to FRONTEND_URL
// itself (www.example.com <-> example.com, keeping the path). The site only works on
// that one origin: the origin check, CORS and the OAuth state cookie all go by it.
// Any other host (the API's own in local dev, a platform's health check) is left alone.

use axum::{
    extract::{Request, State},
    http::{header, Uri},
    middleware::Next,
    response::{IntoResponse, Redirect, Response},
};
use std::sync::Arc;

pub struct CanonicalHost {
    // FRONTEND_URL without its trailing slash, e.g. "https://example.com".
    origin: String,
    // The host name to send there, e.g. "www.example.com"; None when FRONTEND_URL has
    // no host to twin (an IP address, a bare "localhost").
    twin: Option<String>,
}

impl CanonicalHost {
    pub fn new(frontend_url: &str) -> Arc<Self> {
        let origin = frontend_url.trim_end_matches('/').to_string();
        let twin = origin
            .parse::<Uri>()
            .ok()
            .and_then(|uri| uri.host().map(www_twin))
            .flatten();
        Arc::new(Self { origin, twin })
    }

    // Where a request for `host` (a Host header, maybe with a port) should go instead.
    fn redirect_for(&self, host: &str) -> Option<&str> {
        let twin = self.twin.as_deref()?;
        let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
        name.eq_ignore_ascii_case(twin).then_some(&self.origin)
    }
}

// "example.com" -> "www.example.com", "www.example.com" -> "example.com".
fn www_twin(host: &str) -> Option<String> {
    let host = host.to_ascii_lowercase();
    if let Some(bare) = host.strip_prefix("www.") {
        return bare.contains('.').then(|| bare.to_string());
    }
    let is_ip = host.parse::<std::net::IpAddr>().is_ok() || host.starts_with('[');
    (host.contains('.') && !is_ip).then(|| format!("www.{host}"))
}

pub async fn redirect(
    State(canonical): State<Arc<CanonicalHost>>,
    request: Request,
    next: Next,
) -> Response {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .or_else(|| request.uri().host());
    if let Some(origin) = host.and_then(|host| canonical.redirect_for(host)) {
        let path = request
            .uri()
            .path_and_query()
            .map_or("/", |path| path.as_str());
        // 308 keeps the method and body, so a POST lands as a POST.
        return Redirect::permanent(&format!("{origin}{path}")).into_response();
    }
    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn twins_the_www_spelling_both_ways() {
        assert_eq!(www_twin("example.com").as_deref(), Some("www.example.com"));
        assert_eq!(www_twin("www.example.com").as_deref(), Some("example.com"));
        assert_eq!(www_twin("Example.COM").as_deref(), Some("www.example.com"));
    }

    #[test]
    fn leaves_hosts_without_a_twin() {
        assert_eq!(www_twin("localhost"), None);
        assert_eq!(www_twin("127.0.0.1"), None);
        assert_eq!(www_twin("www.localhost"), None);
    }

    #[test]
    fn redirects_only_the_twin() {
        let canonical = CanonicalHost::new("https://112turnuva.com/");
        assert_eq!(
            canonical.redirect_for("www.112turnuva.com"),
            Some("https://112turnuva.com")
        );
        assert_eq!(
            canonical.redirect_for("WWW.112turnuva.com:443"),
            Some("https://112turnuva.com")
        );
        assert_eq!(canonical.redirect_for("112turnuva.com"), None);
        assert_eq!(canonical.redirect_for("app.up.railway.app"), None);
        assert_eq!(canonical.redirect_for("127.0.0.1:8080"), None);
    }

    #[test]
    fn local_dev_redirects_nothing() {
        let canonical = CanonicalHost::new("http://localhost:5173");
        assert_eq!(canonical.redirect_for("localhost:8080"), None);
        assert_eq!(canonical.redirect_for("127.0.0.1:8080"), None);
    }

    #[test]
    fn www_frontend_takes_the_bare_host() {
        let canonical = CanonicalHost::new("https://www.example.com");
        assert_eq!(
            canonical.redirect_for("example.com"),
            Some("https://www.example.com")
        );
        assert_eq!(canonical.redirect_for("www.example.com"), None);
    }
}
