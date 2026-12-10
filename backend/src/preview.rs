//! Link previews: the Open Graph tags Discord (and other sites that unfurl links) read
//! from a page's HTML. The frontend is a single-page app and those crawlers don't run its
//! JavaScript, so the backend writes the tags into index.html as it serves each page: a
//! match's own for /match/:id, the site's for every other page.
//!
//! Only what the public match page shows goes in: team names, the stage, the time, the
//! score, the referee and the streamer. A potential match has no page, so it gets the
//! site's preview, as does a match that isn't there or can't be read.

use std::sync::Arc;

use axum::{
    extract::State,
    http::{header, HeaderValue, Uri},
    response::{Html, IntoResponse, Response},
};
use sqlx::PgPool;
use time::{OffsetDateTime, UtcOffset};
use uuid::Uuid;

use crate::{
    db::{self, bracket::Side, discord::MatchInfo, matches::MatchKind},
    views::lobby_name,
};

// As the frontend names things (lib/usePageTitle.ts): "Takımlar · 112servis 2026", and
// the site's own title on pages that name nothing.
const SITE: &str = "112servis 2026";
const SITE_TITLE: &str = "112servis 2026 Turnuva";
const SITE_DESCRIPTION: &str = "112'nin Son Kış Turnuvası: osu! 2v2 turnuvası. \
     Takımlar, mappool, bracket, canlı maçlar, istatistikler ve Pick'em.";

// Turkey keeps UTC+3 all year, and the tournament is played on its clock.
const TURKEY: UtcOffset = match UtcOffset::from_hms(3, 0, 0) {
    Ok(offset) => offset,
    Err(_) => panic!("UTC+3 is a valid offset"),
};

/// An image in frontend/public, served at its own unhashed path.
struct Image {
    path: &'static str,
    width: u32,
    height: u32,
    alt: &'static str,
    /// Shown across the embed (summary_large_image) rather than as a thumbnail beside it.
    large: bool,
}

// The landing page's head, across the site's preview: the top bar's trophy in its halo over
// the title wordmark, on the site's winter backdrop.
const BANNER: Image = Image {
    path: "/preview-site.jpg",
    width: 1200,
    height: 630,
    alt: "Karlı bir kış gecesinde kupa ve \"112'nin Son Kış Turnuvası\" yazısı",
    large: true,
};

// The trophy on the backdrop, as a match preview's thumbnail, so the text leads.
const CREST: Image = Image {
    path: "/preview-match.jpg",
    width: 600,
    height: 600,
    alt: "112servis 2026 kupası",
    large: false,
};

/// What a page's preview says.
struct Preview {
    /// og:title, without the site's name (Discord shows og:site_name above it).
    title: String,
    /// The browser tab's title, as the frontend would set it once loaded.
    page_title: String,
    description: String,
    /// The page's own path, when it has one worth linking (og:url).
    path: Option<String>,
    image: &'static Image,
}

impl Preview {
    fn site() -> Self {
        Preview {
            title: SITE_TITLE.into(),
            page_title: SITE_TITLE.into(),
            description: SITE_DESCRIPTION.into(),
            path: None,
            image: &BANNER,
        }
    }
}

/// index.html, split where the tags go, with what's needed to fill them.
pub struct Pages {
    /// Everything before `</head>`, its `<title>` taken out (each page writes its own).
    head: String,
    /// `</head>` and everything after it.
    tail: String,
    /// FRONTEND_URL without its trailing slash: Discord needs absolute URLs.
    base: String,
    db: PgPool,
}

impl Pages {
    pub fn new(index_html: &str, frontend_url: &str, db: PgPool) -> Self {
        let html = without_title(index_html);
        let (head, tail) = match html.find("</head>") {
            // From the start of `</head>`'s line, so the tags go on lines of their own.
            Some(at) => {
                let line = html[..at].rfind('\n').map_or(at, |i| i + 1);
                html.split_at(if html[line..at].trim().is_empty() {
                    line
                } else {
                    at
                })
            }
            // Not the build's index.html: served as it is, nothing added.
            None => (html.as_str(), ""),
        };
        Pages {
            head: head.to_string(),
            tail: tail.to_string(),
            base: frontend_url.trim_end_matches('/').to_string(),
            db,
        }
    }

    fn render(&self, preview: &Preview) -> String {
        if self.tail.is_empty() {
            return self.head.clone();
        }
        let mut html = String::with_capacity(self.head.len() + self.tail.len() + 2048);
        html.push_str(&self.head);
        html.push_str(&self.tags(preview));
        html.push_str(&self.tail);
        html
    }

    fn tags(&self, p: &Preview) -> String {
        let image = p.image;
        let mut tags = vec![
            format!("<title>{}</title>", escape(&p.page_title)),
            meta("name", "description", &p.description),
            meta("property", "og:site_name", SITE),
            meta("property", "og:type", "website"),
            meta("property", "og:locale", "tr_TR"),
            meta("property", "og:title", &p.title),
            meta("property", "og:description", &p.description),
        ];
        if let Some(path) = &p.path {
            tags.push(meta("property", "og:url", &format!("{}{path}", self.base)));
        }
        tags.extend([
            meta(
                "property",
                "og:image",
                &format!("{}{}", self.base, image.path),
            ),
            meta("property", "og:image:width", &image.width.to_string()),
            meta("property", "og:image:height", &image.height.to_string()),
            meta("property", "og:image:alt", image.alt),
            meta(
                "name",
                "twitter:card",
                if image.large {
                    "summary_large_image"
                } else {
                    "summary"
                },
            ),
        ]);
        tags.iter().map(|tag| format!("    {tag}\n")).collect()
    }

    async fn preview(&self, path: &str) -> Preview {
        let Some(id) = match_id(path) else {
            return Preview::site();
        };
        match db::discord::match_info(&self.db, id).await {
            Ok(Some(info)) if info.kind != MatchKind::Potential => {
                match_preview(&info, OffsetDateTime::now_utc())
            }
            Ok(_) => Preview::site(),
            Err(err) => {
                tracing::warn!(error = ?err, %id, "could not read a match for its link preview");
                Preview::site()
            }
        }
    }
}

/// Every page of the frontend: index.html with its preview. Checked by browsers each
/// time, like index.html was (a stale one would point at build files a deploy removed).
pub async fn page(State(pages): State<Arc<Pages>>, uri: Uri) -> Response {
    let preview = pages.preview(uri.path()).await;
    let mut response = Html(pages.render(&preview)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}

// The match of a /match/:id path.
fn match_id(path: &str) -> Option<Uuid> {
    let id = path.strip_prefix("/match/")?.trim_end_matches('/');
    Uuid::parse_str(id).ok()
}

fn match_preview(info: &MatchInfo, now: OffsetDateTime) -> Preview {
    let title = match_title(info);
    let mut lines = Vec::new();

    let stage = info
        .stage_name
        .as_deref()
        .map(|name| match info.stage_best_of {
            Some(n) => format!("{name} · Bo{n}"),
            None => name.to_string(),
        });
    match info.kind {
        MatchKind::Qualifier => {
            let entries = format!("{} takım", info.entries);
            lines.push(match stage {
                Some(stage) => format!("{stage} · {entries}"),
                None => format!("Eleme · {entries}"),
            });
        }
        _ => lines.extend(stage),
    }

    lines.push(status(info, now));

    let staff: Vec<String> = [
        info.referee_username
            .as_deref()
            .map(|u| format!("Hakem: {u}")),
        info.streamer_username
            .as_deref()
            .map(|u| format!("Yayıncı: {u}")),
    ]
    .into_iter()
    .flatten()
    .collect();
    if !staff.is_empty() {
        lines.push(staff.join(" · "));
    }

    Preview {
        page_title: format!("{title} · {SITE}"),
        title,
        description: lines.join("\n"),
        path: Some(format!("/match/{}", info.id)),
        image: &CREST,
    }
}

// As the match page names its tab (roomTitle in frontend/src/lib/liveRoom.ts): "W3:
// Takım A vs Takım B", or "Lobi C" for a qualifier lobby.
fn match_title(info: &MatchInfo) -> String {
    if info.kind == MatchKind::Qualifier {
        return format!("Lobi {}", lobby_name(info.lobby_index.unwrap_or_default()));
    }
    let code = match (info.side, info.number) {
        (Some(Side::Winners), Some(n)) => format!("W{n}"),
        (Some(Side::Losers), Some(n)) => format!("L{n}"),
        _ => "Maç".to_string(),
    };
    let name = |n: &Option<String>| n.clone().unwrap_or_else(|| "Belirlenmedi".into());
    format!(
        "{code}: {} vs {}",
        name(&info.team1_name),
        name(&info.team2_name)
    )
}

// Where the match stands: its result, that it's being played, or when it will be.
fn status(info: &MatchInfo, now: OffsetDateTime) -> String {
    let lobby = info.kind == MatchKind::Qualifier;
    if info.concluded_at.is_some() {
        return match (lobby, score_line(info)) {
            (false, Some(line)) if info.forfeit_slot.is_some() => {
                format!("Sonuç: {line} (hükmen)")
            }
            (false, Some(line)) => format!("Sonuç: {line}"),
            (true, _) => "Lobi tamamlandı.".into(),
            (false, None) => "Maç tamamlandı.".into(),
        };
    }
    // A room is open: the match page follows it live.
    if !info.mp_ids.is_empty() {
        return match (lobby, score_line(info)) {
            (false, Some(line)) => format!("🔴 Şu an oynanıyor: {line}"),
            _ => "🔴 Şu an oynanıyor, canlı takip et!".into(),
        };
    }
    let what = if lobby { "Lobi" } else { "Maç" };
    match info.starts_at {
        Some(at) if at > now => format!("{what} saati: {} (TSİ)", turkish_time(at)),
        Some(at) => format!("{what} saati: {} (TSİ), başlamak üzere", turkish_time(at)),
        None => format!("{what} saati henüz belli değil."),
    }
}

// "Takım A 3 – 1 Takım B", "Takım A FF – W Takım B" when team 1 forfeited; None
// without a score or a forfeit.
fn score_line(info: &MatchInfo) -> Option<String> {
    let team1 = info.team1_name.as_deref().unwrap_or("?");
    let team2 = info.team2_name.as_deref().unwrap_or("?");
    let (s1, s2) = match info.forfeit_slot {
        Some(1) => ("FF".to_string(), "W".to_string()),
        Some(_) => ("W".to_string(), "FF".to_string()),
        None => (info.team1_score?.to_string(), info.team2_score?.to_string()),
    };
    Some(format!("{team1} {s1} – {s2} {team2}"))
}

// "15 Ekim Perşembe 21:00", as the site shows match times (formatMatchTime), on
// Turkey's clock.
fn turkish_time(at: OffsetDateTime) -> String {
    const MONTHS: [&str; 12] = [
        "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim",
        "Kasım", "Aralık",
    ];
    const DAYS: [&str; 7] = [
        "Pazartesi",
        "Salı",
        "Çarşamba",
        "Perşembe",
        "Cuma",
        "Cumartesi",
        "Pazar",
    ];
    let at = at.to_offset(TURKEY);
    format!(
        "{} {} {} {:02}:{:02}",
        at.day(),
        MONTHS[usize::from(u8::from(at.month())) - 1],
        DAYS[usize::from(at.weekday().number_days_from_monday())],
        at.hour(),
        at.minute()
    )
}

fn meta(attr: &str, key: &str, content: &str) -> String {
    format!(r#"<meta {attr}="{key}" content="{}" />"#, escape(content))
}

// Team names are the players' own: nothing in them may close the attribute or the tag.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            // The description's lines stay lines without the tag breaking over them.
            '\n' => out.push_str("&#10;"),
            c => out.push(c),
        }
    }
    out
}

// index.html without its <title> element (and its line, when it's alone on one).
fn without_title(html: &str) -> String {
    let (Some(start), Some(close)) = (html.find("<title>"), html.find("</title>")) else {
        return html.to_string();
    };
    if close < start {
        return html.to_string();
    }
    let end = close + "</title>".len();
    let line_start = html[..start].rfind('\n').map_or(0, |i| i + 1);
    let rest = &html[end..];
    // index.html may come with Windows line endings.
    let next_line = rest
        .strip_prefix("\r\n")
        .or_else(|| rest.strip_prefix('\n'));
    match next_line {
        Some(next) if html[line_start..start].trim().is_empty() => {
            format!("{}{next}", &html[..line_start])
        }
        _ => format!("{}{rest}", &html[..start]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::macros::datetime;

    fn info(kind: MatchKind) -> MatchInfo {
        MatchInfo {
            id: Uuid::nil(),
            kind,
            parent_id: None,
            starts_at: None,
            concluded_at: None,
            archived: false,
            side: Some(Side::Winners),
            number: Some(3),
            lobby_index: Some(3),
            team1_id: None,
            team2_id: None,
            team1_name: Some("Sokak Kedileri".into()),
            team2_name: Some("Tatlı <Krizi>".into()),
            team1_score: None,
            team2_score: None,
            forfeit_slot: None,
            team1_banner_at: None,
            team2_banner_at: None,
            referee_id: None,
            referee_username: None,
            referee_discord_id: Some("1234".into()),
            referee_in_guild: None,
            streamer_id: None,
            streamer_username: None,
            streamer_discord_id: None,
            streamer_in_guild: None,
            stage_id: None,
            stage_name: Some("Çeyrek Final".into()),
            stage_best_of: Some(9),
            mp_ids: vec![],
            entries: 4,
        }
    }

    const NOW: OffsetDateTime = datetime!(2026-12-01 12:00 UTC);

    #[test]
    fn match_paths_are_read() {
        let id = Uuid::from_u128(0x1234_5678_9abc_def0_1234_5678_9abc_def0);
        assert_eq!(match_id(&format!("/match/{id}")), Some(id));
        assert_eq!(match_id(&format!("/match/{id}/")), Some(id));
        assert_eq!(match_id("/match/12"), None);
        assert_eq!(match_id("/bracket"), None);
        assert_eq!(match_id(&format!("/admin/referee/{id}")), None);
    }

    #[test]
    fn an_upcoming_match_gives_its_time_on_turkeys_clock() {
        let mut m = info(MatchKind::Bracket);
        m.starts_at = Some(datetime!(2026-12-05 17:00 UTC));
        m.referee_username = Some("hakem".into());
        let p = match_preview(&m, NOW);
        assert_eq!(p.title, "W3: Sokak Kedileri vs Tatlı <Krizi>");
        assert_eq!(
            p.page_title,
            "W3: Sokak Kedileri vs Tatlı <Krizi> · 112servis 2026"
        );
        assert_eq!(
            p.description,
            "Çeyrek Final · Bo9\nMaç saati: 5 Aralık Cumartesi 20:00 (TSİ)\nHakem: hakem"
        );
        assert_eq!(
            p.path.as_deref(),
            Some(format!("/match/{}", Uuid::nil()).as_str())
        );
    }

    #[test]
    fn a_match_says_where_it_stands() {
        let mut m = info(MatchKind::Bracket);
        m.team1_name = None;
        assert_eq!(match_title(&m), "W3: Belirlenmedi vs Tatlı <Krizi>");
        assert_eq!(status(&m, NOW), "Maç saati henüz belli değil.");

        let mut m = info(MatchKind::Bracket);
        m.mp_ids = vec![1];
        assert_eq!(status(&m, NOW), "🔴 Şu an oynanıyor, canlı takip et!");
        m.team1_score = Some(2);
        m.team2_score = Some(1);
        assert_eq!(
            status(&m, NOW),
            "🔴 Şu an oynanıyor: Sokak Kedileri 2 – 1 Tatlı <Krizi>"
        );
        m.concluded_at = Some(NOW);
        assert_eq!(status(&m, NOW), "Sonuç: Sokak Kedileri 2 – 1 Tatlı <Krizi>");
        m.forfeit_slot = Some(2);
        assert_eq!(
            status(&m, NOW),
            "Sonuç: Sokak Kedileri W – FF Tatlı <Krizi> (hükmen)"
        );
    }

    #[test]
    fn a_lobby_names_its_stage_and_teams() {
        let mut m = info(MatchKind::Qualifier);
        m.stage_name = Some("Elemeler".into());
        m.stage_best_of = None;
        m.streamer_username = Some("yayinci".into());
        m.starts_at = Some(datetime!(2026-11-30 18:30 UTC));
        let p = match_preview(&m, NOW);
        assert_eq!(p.title, "Lobi C");
        assert_eq!(
            p.description,
            "Elemeler · 4 takım\nLobi saati: 30 Kasım Pazartesi 21:30 (TSİ), başlamak üzere\nYayıncı: yayinci"
        );
        m.concluded_at = Some(NOW);
        assert_eq!(status(&m, NOW), "Lobi tamamlandı.");
    }

    fn pages(index: &str) -> Pages {
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/unused")
            .unwrap();
        Pages::new(index, "https://example.com/", db)
    }

    #[tokio::test]
    async fn the_tags_go_in_the_head_escaped() {
        let index = "<html>\n  <head>\n    <meta charset=\"UTF-8\" />\n    <title>Old</title>\n  </head>\n  <body></body>\n</html>\n";
        let pages = pages(index);
        let html = pages.render(&match_preview(&info(MatchKind::Bracket), NOW));
        assert!(!html.contains("Old"), "{html}");
        assert_eq!(html.matches("<title>").count(), 1, "{html}");
        assert!(html
            .contains("<title>W3: Sokak Kedileri vs Tatlı &lt;Krizi&gt; · 112servis 2026</title>"));
        assert!(html.contains(
            r#"<meta property="og:title" content="W3: Sokak Kedileri vs Tatlı &lt;Krizi&gt;" />"#
        ));
        assert!(html.contains(
            r#"<meta property="og:image" content="https://example.com/preview-match.jpg" />"#
        ));
        assert!(html.contains(r#"<meta name="twitter:card" content="summary" />"#));
        assert!(html.contains(&format!(
            r#"<meta property="og:url" content="https://example.com/match/{}" />"#,
            Uuid::nil()
        )));
        // Players' Discord accounts are staff-only.
        assert!(!html.contains("1234"));
        // Everything lands inside <head>, the body as it was.
        let head_end = html.find("</head>").unwrap();
        assert!(html.find("og:title").unwrap() < head_end);
        assert!(
            html.ends_with("  </head>\n  <body></body>\n</html>\n"),
            "{html}"
        );

        // Any other page gets the site's preview, the banner across it.
        let html = pages.render(&pages.preview("/bracket").await);
        assert!(html.contains("<title>112servis 2026 Turnuva</title>"));
        assert!(html.contains(
            r#"<meta property="og:image" content="https://example.com/preview-site.jpg" />"#
        ));
        assert!(html.contains(r#"<meta name="twitter:card" content="summary_large_image" />"#));
        assert!(!html.contains("og:url"));
    }

    #[tokio::test]
    async fn a_page_without_a_head_is_left_alone() {
        assert_eq!(
            pages("<div id=root>").render(&Preview::site()),
            "<div id=root>"
        );
    }

    #[test]
    fn escaping_covers_attributes() {
        assert_eq!(
            escape("a\"b'c<d>&\ne"),
            "a&quot;b&#39;c&lt;d&gt;&amp;&#10;e"
        );
    }

    #[test]
    fn the_title_goes_with_its_line() {
        assert_eq!(
            without_title("<head>\r\n    <title>X</title>\r\n  </head>"),
            "<head>\r\n  </head>"
        );
        assert_eq!(
            without_title("<head>\n    <title>X</title>\n  </head>"),
            "<head>\n  </head>"
        );
        assert_eq!(
            without_title("<head><title>X</title></head>"),
            "<head></head>"
        );
    }
}
