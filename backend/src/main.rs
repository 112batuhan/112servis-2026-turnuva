mod application;
mod auth;
mod bancho;
mod banner;
mod canonical_host;
mod category;
mod config;
mod db;
mod discord;
mod discord_api;
mod draft;
mod error;
mod handlers;
mod live;
mod mods;
mod osu_api;
mod pickem;
mod pool_import;
mod potentials;
mod preview;
mod rank_refresh;
mod rate_limit;
mod role;
mod room_scores;
mod schedule;
mod secret;
mod seeding;
mod services;
mod stage_track;
mod stats;
mod stats_cache;
mod supervise;
mod team_rank;
mod views;

use axum::{
    http::{header, HeaderValue, StatusCode},
    routing::get,
    Router,
};
use clap::Parser;
use config::Config;
use oauth2::{
    basic::BasicClient, AuthUrl, ClientId, ClientSecret, EndpointNotSet, EndpointSet, RedirectUrl,
    TokenUrl,
};
use sqlx::PgPool;
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tower_http::{
    compression::{
        predicate::{DefaultPredicate, Predicate},
        CompressionLayer,
    },
    cors::CorsLayer,
    services::ServeDir,
    set_header::{SetResponseHeader, SetResponseHeaderLayer},
    trace::{DefaultMakeSpan, DefaultOnResponse, TraceLayer},
};

// An OAuth client with its authorization and token endpoints set.
pub type OAuthClient =
    BasicClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointSet>;

// osu! and Discord requests give up after these, so a hung one can't hold anything
// (a rank refresh holds its lock while it calls osu!).
const HTTP_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HTTP_REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

// oauth_states only guards the few minutes of an OAuth handshake; postgres holds the
// real user state.
#[derive(Clone)]
pub struct AppState {
    pub osu_client: OAuthClient,
    pub discord_client: OAuthClient,
    // For osu! and Discord API calls.
    pub http_client: reqwest::Client,
    // For OAuth token exchanges (no redirects, as oauth2 asks), and the profile
    // request right after each, which reuses the exchange's connection.
    pub oauth_http: reqwest::Client,
    pub db: PgPool,
    pub oauth_states: auth::OAuthStates,
    // Encrypts the bots' IRC passwords in the database; None without BOT_SECRET_KEY.
    pub bot_secret: Option<Arc<secret::BotSecret>>,
    // Startup configuration (env-derived). Behind an Arc so cloning AppState — which
    // axum does per request — is a cheap refcount bump rather than copying strings.
    pub config: Arc<Config>,
    // osu! app access token (client-credentials grant) for public API calls.
    pub osu_app_token: Arc<Mutex<Option<osu_api::token::OsuAppToken>>>,
    // Held while every team member's rank is being refreshed.
    pub rank_refresh_lock: Arc<tokio::sync::Mutex<()>>,
    pub badge_check: rank_refresh::BadgeCheckState,
    // The site's bots on Bancho, which follow every multiplayer room.
    pub bancho: bancho::Bancho,
    // Each referee's own Bancho IRC connection, shared by their tabs, and failed logins.
    pub irc_users: bancho::relay::IrcUsers,
    // osu!'s record of the rooms the pages read without the bots (matches that are over).
    pub osu_records: bancho::OsuRecords,
    // Every open page's live socket: score pushes and referee-page presence.
    pub live: live::Live,
    // The tournament server's bot, when it's configured.
    pub discord: discord::Discord,
    // The statistics last counted, until the site next changes.
    pub stats_cache: stats_cache::StatsCache,
    // The public bracket last read, likewise.
    pub bracket_cache: stats_cache::StatsCache,
    // When each team last uploaded a banner.
    pub banner_cooldowns: banner::Cooldowns,
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt::init();

    let config = Arc::new(Config::parse());

    let osu_client = BasicClient::new(ClientId::new(config.osu_client_id.clone()))
        .set_client_secret(ClientSecret::new(config.osu_client_secret.clone()))
        .set_auth_uri(AuthUrl::new("https://osu.ppy.sh/oauth/authorize".to_string()).unwrap())
        .set_token_uri(TokenUrl::new("https://osu.ppy.sh/oauth/token".to_string()).unwrap())
        .set_redirect_uri(
            RedirectUrl::new(config.osu_redirect_uri.clone()).expect("invalid OSU_REDIRECT_URI"),
        );

    let discord_client = BasicClient::new(ClientId::new(config.discord_client_id.clone()))
        .set_client_secret(ClientSecret::new(config.discord_client_secret.clone()))
        .set_auth_uri(AuthUrl::new("https://discord.com/api/oauth2/authorize".to_string()).unwrap())
        .set_token_uri(TokenUrl::new("https://discord.com/api/oauth2/token".to_string()).unwrap())
        .set_redirect_uri(
            RedirectUrl::new(config.discord_redirect_uri.clone())
                .expect("invalid DISCORD_REDIRECT_URI"),
        );

    let db_pool = db::connect(&config.database_url, config.database_max_connections).await;
    let bot_secret = bot_secret(&config, &db_pool).await;
    auth::spawn_session_cleanup(db_pool.clone());
    let (bancho, bancho_inbox) = bancho::Bancho::new();

    let state = AppState {
        osu_client,
        discord_client,
        http_client: reqwest::Client::builder()
            .connect_timeout(HTTP_CONNECT_TIMEOUT)
            .timeout(HTTP_REQUEST_TIMEOUT)
            .build()
            .expect("could not build the http client"),
        oauth_http: reqwest::Client::builder()
            .connect_timeout(HTTP_CONNECT_TIMEOUT)
            .timeout(HTTP_REQUEST_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("could not build the oauth http client"),
        db: db_pool,
        oauth_states: auth::OAuthStates::default(),
        bot_secret,
        config: Arc::clone(&config),
        osu_app_token: Arc::new(Mutex::new(None)),
        rank_refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
        badge_check: Default::default(),
        bancho,
        irc_users: bancho::relay::IrcUsers::default(),
        osu_records: bancho::OsuRecords::default(),
        live: live::Live::default(),
        discord: discord::Discord::new(&config.discord_bot),
        stats_cache: stats_cache::StatsCache::stats(),
        bracket_cache: stats_cache::StatsCache::bracket(),
        banner_cooldowns: banner::Cooldowns::default(),
    };
    stats_cache::spawn_invalidation(&state);
    // Seeds loaded straight into the database, and bracket changes from before potential
    // matches existed, get theirs now.
    if let Err(err) = services::bracket::resync_potentials(&state).await {
        tracing::error!(error = ?err, "could not work out the potential matches");
    }
    rank_refresh::spawn_daily_refresh(state.clone());
    discord::spawn(&state).await;
    bancho::spawn(&state, bancho_inbox);

    let cors = CorsLayer::new()
        .allow_origin(
            config
                .frontend_url
                .parse::<axum::http::HeaderValue>()
                .unwrap(),
        )
        .allow_credentials(true)
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PUT,
            axum::http::Method::PATCH,
            axum::http::Method::DELETE,
        ])
        .allow_headers([axum::http::header::CONTENT_TYPE]);

    let mut api = Router::new()
        .merge(handlers::user::routes())
        .merge(handlers::admin::routes())
        .merge(handlers::applications::routes())
        .merge(handlers::arg::routes())
        .merge(handlers::mappool::routes())
        .merge(handlers::matches::routes())
        .merge(handlers::bracket::routes())
        .merge(handlers::referee::routes())
        .merge(handlers::reschedule::routes())
        .merge(handlers::rules::routes())
        .merge(handlers::seeding::routes())
        .merge(handlers::stages::routes())
        .merge(handlers::stats::routes())
        .merge(handlers::notifications::routes())
        .merge(handlers::pickem::routes())
        .merge(handlers::irc::routes())
        .merge(handlers::bancho::routes())
        .merge(handlers::live::routes())
        .merge(handlers::discord::routes())
        .merge(handlers::team::routes());
    if config.dev_login {
        tracing::warn!("DEV_LOGIN is on: anyone can sign in as any account via /api/dev");
        api = api.merge(handlers::dev::routes());
    }
    if !config.rate_limit {
        tracing::warn!("RATE_LIMIT is off: the backend takes requests at any rate");
    }

    // Each part answers its own unknown paths, so only what's left over reaches the
    // frontend below: an API caller gets a not_found error, never the app's HTML.
    let mut app = Router::new()
        .nest("/auth", handlers::auth::routes().fallback(not_found))
        .nest("/api", api.fallback(not_found));
    // Inside CORS, so a refusal still carries its headers and preflights aren't counted.
    if config.rate_limit {
        app = app.layer(rate_limit::api_layer(config.client_ip_header()));
    }
    let db = state.db.clone();
    let mut app = app.layer(cors).with_state(state);

    // Serves the built frontend (see STATIC_DIR) when present, so a single container can
    // host both.
    let static_dir = Path::new(&config.static_dir);
    if let Ok(index) = std::fs::read_to_string(static_dir.join("index.html")) {
        let limit = config
            .rate_limit
            .then(|| rate_limit::frontend_layer(config.client_ip_header()));
        let pages = preview::Pages::new(&index, &config.frontend_url, db);
        app = serve_frontend(app, static_dir, Arc::new(pages), limit);
    }

    // Responses are compressed here unless a reverse proxy in front does it; a WebSocket
    // upgrade never is.
    let compress =
        DefaultPredicate::new().and(|status: axum::http::StatusCode, _: _, _: &_, _: &_| {
            status != axum::http::StatusCode::SWITCHING_PROTOCOLS
        });
    let app = security_headers(app, config.secure_cookies())
        .layer(CompressionLayer::new().compress_when(compress))
        // www.<site> (or the bare host, when the site is on www) goes to FRONTEND_URL.
        .layer(axum::middleware::from_fn_with_state(
            canonical_host::CanonicalHost::new(&config.frontend_url),
            canonical_host::redirect,
        ))
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(DefaultMakeSpan::new().level(tracing::Level::INFO))
                .on_response(DefaultOnResponse::new().level(tracing::Level::INFO)),
        );

    let listener = tokio::net::TcpListener::bind(&config.server_addr)
        .await
        .unwrap();
    tracing::info!("backend listening on http://{}", config.server_addr);
    // With each connection's address, which the rate limit counts by.
    let app = app.into_make_service_with_connect_info::<std::net::SocketAddr>();
    let server = axum::serve(listener, app).with_graceful_shutdown(async {
        shutdown_signal().await;
        tracing::info!("shutdown requested");
    });
    tokio::select! {
        result = server => result.unwrap(),
        // Open WebSockets would keep it waiting, so requests get a few seconds to finish
        // (inside Docker's 10 s stop timeout) and the rest are cut off.
        () = async {
            shutdown_signal().await;
            tokio::time::sleep(SHUTDOWN_GRACE).await;
        } => tracing::warn!("shutting down with connections still open"),
    }
    tracing::info!("backend stopped");
}

// Reads BOT_SECRET_KEY and encrypts the bot passwords still saved in plaintext. A key
// that isn't 64 hex digits stops the server rather than leaving the bots offline.
async fn bot_secret(config: &Config, db: &PgPool) -> Option<Arc<secret::BotSecret>> {
    let key = config
        .bot_secret_key
        .as_deref()
        .filter(|key| !key.trim().is_empty());
    let Some(key) = key else {
        match db::bancho::count_plaintext(db).await {
            Ok(0) => {}
            Ok(n) => tracing::warn!(
                "{n} bot passwords are saved in plaintext; set BOT_SECRET_KEY to encrypt them"
            ),
            Err(err) => tracing::error!(error = ?err, "could not read the bot accounts"),
        }
        return None;
    };
    let secret = secret::BotSecret::from_hex(key)
        .expect("BOT_SECRET_KEY must be 64 hex digits (openssl rand -hex 32)");
    match db::bancho::encrypt_plaintext(db, &secret).await {
        Ok(0) => {}
        Ok(n) => tracing::info!("encrypted {n} bot passwords"),
        Err(err) => tracing::error!(error = ?err, "could not encrypt the bot passwords"),
    }
    Some(Arc::new(secret))
}

// An /api or /auth path no route matches.
async fn not_found() -> error::AppError {
    error::GeneralError::NotFound.into()
}

// The built frontend, behind the backend's own routes. /assets holds the build's hashed
// files, where a missing one is a real 404. Every other path is a file from public/ or
// one of the app's pages, which the frontend's router draws, so it gets index.html with
// a 200 (search engines and link previews take a 404 for a missing page) and the page's
// link preview tags (`pages`). The build's file names carry a hash of their contents, so
// a file found in /assets never changes and browsers may keep it for a year without
// asking again. Everything else keeps its name across deploys, so browsers check it each
// time (a public/ file gets a 304 when it's unchanged): a stale index.html would point at
// build files the new deploy no longer has. With a `limit`,
// all of it shares the frontend's (loose) rate limit.
fn serve_frontend(
    app: Router,
    static_dir: &Path,
    pages: Arc<preview::Pages>,
    limit: Option<rate_limit::Layer>,
) -> Router {
    let assets = SetResponseHeader::overriding(
        ServeDir::new(static_dir.join("assets")),
        header::CACHE_CONTROL,
        cache_hashed_file,
    );
    // index.html with the page's link preview (preview.rs), never the file as it is.
    let page = get(preview::page).with_state(pages);
    let files = SetResponseHeader::overriding(
        ServeDir::new(static_dir)
            .append_index_html_on_directories(false)
            .fallback(page.clone()),
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache"),
    );
    let frontend = Router::new()
        .route("/", page)
        .nest_service("/assets", assets)
        .fallback_service(files);
    match limit {
        Some(limit) => app.merge(frontend.layer(limit)),
        None => app.merge(frontend),
    }
}

// Only a file that was found (or is unchanged) is cached; a 404 isn't.
fn cache_hashed_file<B>(response: &axum::http::Response<B>) -> Option<HeaderValue> {
    let status = response.status();
    (status.is_success() || status == StatusCode::NOT_MODIFIED)
        .then(|| HeaderValue::from_static("public, max-age=31536000, immutable"))
}

// On every response: no other site may frame ours (clickjacking), browsers don't guess
// content types, and, when the site is on https, browsers use https only for a year.
fn security_headers(app: Router, https: bool) -> Router {
    let app = app
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ));
    if https {
        app.layer(SetResponseHeaderLayer::if_not_present(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000"),
        ))
    } else {
        app
    }
}

// How long requests in flight get to finish once the backend is told to stop.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(8);

// Resolves on ctrl-c or SIGTERM (what `docker stop` sends).
async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("could not listen for ctrl-c");
    };
    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("could not listen for SIGTERM")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {}
        _ = terminate => {}
    }
}

#[cfg(test)]
mod tests {
    use super::{not_found, security_headers, serve_frontend};
    use axum::{
        body::{to_bytes, Body},
        http::{header, Request, StatusCode},
        routing::get,
        Router,
    };
    use tower::ServiceExt;

    // The real wiring: a backend part with its own fallback, then the frontend.
    fn app(static_dir: &std::path::Path) -> Router {
        let api = Router::new().route("/ping", get(|| async { "pong" }));
        let index = std::fs::read_to_string(static_dir.join("index.html")).unwrap();
        // Never connected: no test here asks for a match that's there.
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/unused")
            .unwrap();
        let pages = crate::preview::Pages::new(&index, "https://example.com", db);
        let app = serve_frontend(
            Router::new().nest("/api", api.fallback(not_found)),
            static_dir,
            std::sync::Arc::new(pages),
            Some(crate::rate_limit::frontend_layer(None)),
        );
        security_headers(app, true)
    }

    async fn headers(app: &Router, path: &str) -> axum::http::HeaderMap {
        let request = Request::get(path).body(Body::empty()).unwrap();
        app.clone()
            .oneshot(request)
            .await
            .unwrap()
            .headers()
            .clone()
    }

    async fn get_path(app: &Router, path: &str) -> (StatusCode, String) {
        let request = Request::get(path).body(Body::empty()).unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8_lossy(&body).into_owned())
    }

    #[tokio::test]
    async fn each_path_gets_its_own_answer() {
        let dir = std::env::temp_dir().join(format!("spa-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("index.html"), "<div id=root>").unwrap();
        std::fs::write(dir.join("favicon.png"), "png").unwrap();
        std::fs::write(dir.join("assets/app.js"), "js").unwrap();
        let app = app(&dir);

        // Pages the frontend draws, known or not, get the app with a 200.
        for page in [
            "/",
            "/bracket",
            "/match/12",
            "/admin/referee/3",
            "/no-such-page",
        ] {
            assert_eq!(
                get_path(&app, page).await,
                (StatusCode::OK, "<div id=root>".into()),
                "{page}"
            );
        }
        // Files are served as themselves.
        assert_eq!(
            get_path(&app, "/favicon.png").await,
            (StatusCode::OK, "png".into())
        );
        assert_eq!(
            get_path(&app, "/assets/app.js").await,
            (StatusCode::OK, "js".into())
        );
        // A missing build file is a real 404, not the app.
        assert_eq!(
            get_path(&app, "/assets/old.js").await.0,
            StatusCode::NOT_FOUND
        );
        // The API keeps its routes and answers unknown ones with its own error.
        assert_eq!(
            get_path(&app, "/api/ping").await,
            (StatusCode::OK, "pong".into())
        );
        let (status, body) = get_path(&app, "/api/nope").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(body.contains("\"code\":\"not_found\""), "{body}");

        // Every response carries the security headers.
        for path in [
            "/",
            "/assets/app.js",
            "/assets/old.js",
            "/api/ping",
            "/api/nope",
        ] {
            let headers = headers(&app, path).await;
            assert_eq!(headers[header::X_FRAME_OPTIONS], "DENY", "{path}");
            assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff", "{path}");
            assert_eq!(
                headers[header::STRICT_TRANSPORT_SECURITY],
                "max-age=31536000",
                "{path}"
            );
        }
        // Build files are cached for good, pages and public/ files are checked each time,
        // and a missing build file isn't cached at all.
        assert_eq!(
            headers(&app, "/assets/app.js").await[header::CACHE_CONTROL],
            "public, max-age=31536000, immutable"
        );
        for path in ["/", "/bracket", "/favicon.png"] {
            assert_eq!(
                headers(&app, path).await[header::CACHE_CONTROL],
                "no-cache",
                "{path}"
            );
        }
        assert!(!headers(&app, "/assets/old.js")
            .await
            .contains_key(header::CACHE_CONTROL));

        std::fs::remove_dir_all(&dir).ok();
    }

    // Pages carry the link preview in their head; files are served as they are.
    #[tokio::test]
    async fn pages_carry_the_link_preview() {
        let dir = std::env::temp_dir().join(format!("spa-preview-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        let index = "<html>
  <head>
    <title>Site</title>
  </head>
  <body><div id=root></div></body>
</html>
";
        std::fs::write(dir.join("index.html"), index).unwrap();
        std::fs::write(dir.join("preview-site.jpg"), "jpg").unwrap();
        let app = app(&dir);

        for page in ["/", "/bracket", "/match/12"] {
            let (status, body) = get_path(&app, page).await;
            assert_eq!(status, StatusCode::OK, "{page}");
            assert!(
                body.contains(r#"<meta property="og:title" content="112servis 2026 Turnuva" />"#),
                "{page}: {body}"
            );
            assert!(!body.contains("<title>Site</title>"), "{page}: {body}");
            assert!(body.contains("<div id=root>"), "{page}: {body}");
        }
        assert_eq!(
            get_path(&app, "/preview-site.jpg").await,
            (StatusCode::OK, "jpg".into())
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    // The frontend's limit covers its pages and files, one bucket for both, apart from
    // the API's (which has its own, in main()).
    #[tokio::test]
    async fn the_frontend_has_its_own_rate_limit() {
        let dir = std::env::temp_dir().join(format!("spa-limit-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("index.html"), "<div id=root>").unwrap();
        std::fs::write(dir.join("assets/app.js"), "js").unwrap();
        let app = app(&dir);

        // The bucket refills as the test runs, so it sends until both kinds are refused,
        // which happens only past the burst.
        let mut sent = 0;
        let mut refused = [false, false];
        while refused != [true, true] {
            assert!(sent < 5000, "never refused: {refused:?}");
            let kind = sent % 2;
            let path = ["/bracket", "/assets/app.js"][kind];
            let (status, body) = get_path(&app, path).await;
            if status == StatusCode::TOO_MANY_REQUESTS {
                assert!(sent >= 1000, "refused after only {sent}");
                assert!(body.contains("\"code\":\"too_many_requests\""), "{body}");
                refused[kind] = true;
            }
            sent += 1;
        }
        assert_eq!(
            get_path(&app, "/api/ping").await,
            (StatusCode::OK, "pong".into())
        );

        std::fs::remove_dir_all(&dir).ok();
    }
}
