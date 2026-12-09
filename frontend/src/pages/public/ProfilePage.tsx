import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { API_URL } from "../../api/client";
import { fetchTeamStatus } from "../../api/teams";
import type { Team } from "../../api/types";
import { useSignedInUser } from "../../auth/AuthContext";
import { canPlay, isStaff, PLAYER_LABEL, ROLE_LABELS } from "../../auth/roles";
import { DiscordMark } from "../../components/DiscordMark";
import { Icon } from "../../components/Icon";
import { SectionHead } from "../../components/SectionHead";
import { formatRank, formatTeamValue } from "../../lib/format";
import { usePageTitle } from "../../lib/usePageTitle";
import wordmark from "../../assets/lettering/wordmark.svg";
import "./ProfilePage.css";

/**
 * The signed-in account as the designs draw it: one wide capsule with the player on the left
 * (avatar, name, country and rank), the tournament's trophy and their way to their matches in the
 * middle, and their team on the right; their accounts and roles on tabs along its top.
 */
export function ProfilePage() {
  usePageTitle("Profil");
  const user = useSignedInUser();
  const player = canPlay(user);
  const [team, setTeam] = useState<Team | null>(null);

  useEffect(() => {
    if (!player) return;
    fetchTeamStatus()
      .then((s) => setTeam(s.team))
      .catch(() => setTeam(null));
  }, [player]);

  const roles = user.roles.length === 0 ? [PLAYER_LABEL] : user.roles.map((r) => ROLE_LABELS[r]);

  return (
    <div className="page profile-page">
      <SectionHead level="page" title="Profil" />
      <article className="profile-card" aria-label={user.username}>
        <div className="profile-tabs">
          <a
            className="profile-tab is-icon"
            href={`https://osu.ppy.sh/users/${user.osu_id}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="osu! profilini aç"
            title="osu! profilini aç"
          >
            <Icon name="osu" size={26} />
          </a>
          {user.discord ? (
            <span className="profile-tab is-discord">
              <DiscordMark />@{user.discord.username}
            </span>
          ) : (
            <Link className="profile-tab is-discord is-missing" to="/discord">
              <DiscordMark />
              Discord bağla
            </Link>
          )}
          <span className="profile-tab is-roles">{roles.join(" · ")}</span>
        </div>

        <div className="profile-player">
          <span className="profile-avatar">
            {user.avatar_url && <img src={user.avatar_url} alt="" />}
          </span>
          <div className="profile-player-text">
            <h2 className="profile-name">{user.username}</h2>
            <p className="profile-rank">
              {user.country_code && (
                <span className="pill profile-country" title="Ülke">
                  {user.country_code}
                </span>
              )}
              <span className="profile-rank-figure num" title="Global rank">
                {formatRank(user.global_rank).replace("#", "")}
              </span>
              {user.country_rank && (
                <span className="profile-country-rank num" title={`${user.country_code} rank`}>
                  [{user.country_rank.toLocaleString("tr-TR")}]
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="profile-centre">
          <Icon name="trophy" size={40} className="profile-trophy" />
          <img className="profile-wordmark" src={wordmark} alt="112'nin Son Kış Turnuvası" />
          <Link className="pill pill-sm pill-primary profile-matches" to="/bracket">
            Maçlarım
          </Link>
        </div>

        <div className="profile-team">
          {player && team ? (
            <>
              <Link to="/team" className="pill pill-sm pill-primary profile-team-link">
                Takımım
              </Link>
              <div className="profile-team-line">
                <span className="profile-team-name">{team.name}</span>
                <span className="profile-team-banner">
                  {team.banner_url && <img src={`${API_URL}${team.banner_url}`} alt="" />}
                </span>
              </div>
              <span className="profile-team-value">
                Takım değeri <span className="num">{formatTeamValue(team.team_value)}</span>
              </span>
            </>
          ) : player ? (
            <Link to="/team" className="profile-team-none">
              Takımın yok
              <span className="pill pill-sm pill-primary">Takım kur</span>
            </Link>
          ) : (
            isStaff(user) && (
              <Link to="/admin" className="profile-team-none">
                Yönetim paneli
                <Icon name="arrowRight" size={16} />
              </Link>
            )
          )}
        </div>
      </article>
    </div>
  );
}
