import { useMemo } from "react";
import { Link } from "react-router-dom";
import { loginWithOsu } from "../../api/auth";
import { errorMessage } from "../../api/client";
import type { BracketMatch } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { canPlay } from "../../auth/roles";
import { FixtureRow } from "../../components/FixtureRow";
import { Icon } from "../../components/Icon";
import { LocalTimeNote } from "../../components/LocalTimeNote";
import { PhaseCalendar } from "../../components/PhaseCalendar";
import { SectionHead } from "../../components/SectionHead";
import { compareByTime, fixturePath, incomingSources, withPotentials } from "../../lib/bracket";
import { useTournament } from "../../lib/useTournament";
import wordmark from "../../assets/lettering/wordmark.svg";
import kayitOl from "../../assets/lettering/kayit-ol.svg";
import staffKayit from "../../assets/lettering/staff-kayit.svg";
import "./LandingPage.css";

const UPCOMING_LIMIT = 6;
const RESULTS_LIMIT = 4;

const SOCIALS = [
  { href: import.meta.env.VITE_OSU_URL, label: "osu! forum sayfası", icon: "osu" },
  { href: import.meta.env.VITE_DISCORD_URL, label: "Discord sunucusu", icon: "discord" },
  { href: import.meta.env.VITE_TWITCH_URL, label: "Twitch yayını", icon: "twitch" },
] as const;

/**
 * The front page, as the designs draw it: the wordmark, the tournament in a sentence beside the
 * sign-up buttons and its links, the calendar of its phases, then the coming matches and the
 * latest results as match capsules.
 */
export function LandingPage() {
  const { user } = useAuth();
  const { bracket, phases, loaded, error } = useTournament();
  const matches = useMemo(() => bracket?.matches ?? [], [bracket]);
  const teamsById = useMemo(() => new Map(bracket?.teams.map((t) => [t.id, t])), [bracket]);
  const sources = useMemo(() => incomingSources(matches), [matches]);
  const myTeamId = bracket?.my_team_id ?? null;

  // Potential matches are played too, if their teams get there: they're listed in their bracket match's place.
  const upcoming = withPotentials(matches)
    .filter((m) => !m.concluded_at && m.starts_at)
    .sort(compareByTime)
    .slice(0, UPCOMING_LIMIT);
  const results = matches
    .filter((m) => m.concluded_at)
    .sort((a, b) => (b.concluded_at ?? "").localeCompare(a.concluded_at ?? ""))
    .slice(0, RESULTS_LIMIT);

  const row = (m: BracketMatch) => (
    <li key={m.id}>
      <FixtureRow
        match={m}
        to={fixturePath(m)}
        team1={m.team1_id ? teamsById.get(m.team1_id) : undefined}
        team2={m.team2_id ? teamsById.get(m.team2_id) : undefined}
        sources={sources.get(m.id)}
        ownTeamId={myTeamId}
        showStage
      />
    </li>
  );

  // Signing up: a visitor signs in first; a player without a team goes to form one. Once they're in
  // a team the button leads to it instead.
  const signUp = !user ? (
    <button
      type="button"
      className="landing-signup"
      onClick={loginWithOsu}
      aria-label="Kayıt ol: osu! ile giriş yap"
    >
      <img src={kayitOl} alt="" />
      <span className="landing-signup-flakes" aria-hidden="true" />
    </button>
  ) : canPlay(user) && !myTeamId ? (
    <Link to="/team" className="landing-signup" aria-label="Kayıt ol: takımını kur">
      <img src={kayitOl} alt="" />
      <span className="landing-signup-flakes" aria-hidden="true" />
    </Link>
  ) : null;

  return (
    <div className="page landing">
      <h1 className="landing-wordmark">
        <img src={wordmark} alt="112'nin Son Kış Turnuvası" width={600} height={164} />
        {/* The hand-drawn 112 is the hidden ARG page's door, with nothing to give it away. */}
        <Link to="/kupa" className="landing-door" aria-label="Kupa" />
      </h1>

      <section className="landing-intro" aria-label="Turnuva">
        <span className="landing-intro-mark" aria-hidden="true">
          <Icon name="sparkleOutline" size={44} />
        </span>
        <p className="landing-intro-text">
          112'nin Son Kış Turnuvası Türkçe konuşabilen oyunculara yönelik bir osu! std turnuvasıdır.
          Turnuva formatı 2v2 ts2 ve çift eleme şeklindedir. Standardın aksine bu turnuvada ilk
          seçimler ilk yasaklamalardan önce gerçekleşecektir.
        </p>
        <div className="landing-actions">
          {signUp}
          {(!user || user.can_apply) && (
            <Link to="/apply" className="landing-staff" aria-label="Ekibe katıl">
              <img src={staffKayit} alt="" />
            </Link>
          )}
          {SOCIALS.filter((s) => s.href).map((s) => (
            <a
              key={s.icon}
              className="landing-social"
              href={s.href}
              target="_blank"
              rel="noreferrer"
              aria-label={s.label}
              title={s.label}
            >
              <Icon name={s.icon} size={40} />
            </a>
          ))}
        </div>
      </section>

      {phases.some((p) => p.startsOn || p.endsOn) && (
        <section className="landing-section" aria-labelledby="landing-calendar">
          <SectionHead id="landing-calendar" title="Takvim" />
          <PhaseCalendar phases={phases} />
        </section>
      )}

      {error ? <p className="status">{errorMessage(error)}</p> : null}
      {!loaded && <p className="status">Yükleniyor…</p>}

      {loaded && (
        <>
          <section className="landing-section" aria-labelledby="landing-upcoming">
            <SectionHead
              id="landing-upcoming"
              title="Sıradaki Maçlar"
              below={
                <Link to="/bracket" className="landing-more">
                  Bütün maçlar
                  <Icon name="arrowRight" size={14} />
                </Link>
              }
            />
            <div className="landing-list">
              {upcoming.length > 0 ? (
                <ul className="fixture-list">{upcoming.map(row)}</ul>
              ) : (
                <p className="landing-empty">
                  {matches.length === 0
                    ? "Bracket maçları henüz açıklanmadı."
                    : "Planlanmış maç kalmadı."}
                </p>
              )}
              {upcoming.length > 0 && (
                <LocalTimeNote subject="saatler" className="landing-time-note" />
              )}
            </div>
          </section>

          {results.length > 0 && (
            <section className="landing-section" aria-labelledby="landing-results">
              <SectionHead id="landing-results" title="Son Sonuçlar" />
              <div className="landing-list">
                <ul className="fixture-list">{results.map(row)}</ul>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
