import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../../api/client";
import { useAction } from "../../lib/useAction";
import {
  acceptInvite,
  deleteInvite,
  disbandMyTeam,
  fetchTeamStatus,
  removeMyBanner,
  renameMyTeam,
  searchPlayers,
  sendInvite,
  uploadMyBanner,
} from "../../api/teams";
import { fetchPublicQualifiers } from "../../api/matches";
import type { Invite, PlayerResult, PublicQualifiers, Team, TeamStatus } from "../../api/types";
import { useSignedInUser } from "../../auth/AuthContext";
import { canPlay } from "../../auth/roles";
import { DiscordMark } from "../../components/DiscordMark";
import { ErrorAlert } from "../../components/ErrorAlert";
import { LocalTimeNote } from "../../components/LocalTimeNote";
import { Icon } from "../../components/Icon";
import { MatchReschedules } from "../../components/MatchReschedules";
import { InlineEdit } from "../../components/InlineEdit";
import { LobbyCapsule } from "../../components/LobbyCapsule";
import { SectionHead } from "../../components/SectionHead";
import { TeamMatches } from "../../components/TeamMatches";
import { TeamPlate } from "../../components/TeamPlate";
import { ELIGIBILITY_LABELS, eligibilityBadgeClass } from "../../lib/eligibility";
import {
  BANNER_MAX_BYTES,
  formatBadges,
  formatRank,
  formatTeamValue,
  TEAM_NAME_MAX,
} from "../../lib/format";
import { usePageTitle } from "../../lib/usePageTitle";
import "./TeamPage.css";

const SEARCH_DELAY_MS = 300;

/** Warns when a player of the team left the tournament's Discord server, where its matches are arranged. */
function LeftDiscordNotice({ team, left, myId }: { team: Team; left: string[]; myId: string }) {
  if (left.length === 0) return null;
  if (left.includes(myId)) {
    return (
      <p className="alert alert-error team-rank-warning" role="status">
        Turnuvanın Discord sunucusundan ayrıldın. Maçlarının kanallarını görebilmek için sunucuya
        geri dön.
      </p>
    );
  }
  const names = team.players.filter((p) => left.includes(p.id)).map((p) => p.username);
  return (
    <p className="alert alert-error team-rank-warning" role="status">
      {names.join(", ")} turnuvanın Discord sunucusundan ayrıldı. Maç kanallarını görebilmesi için
      sunucuya geri dönmesi gerekiyor.
    </p>
  );
}

export function TeamPage() {
  usePageTitle("Takımım");
  const user = useSignedInUser();
  const isStaff = !canPlay(user);
  const [status, setStatus] = useState<TeamStatus | null>(null);
  // A change, then the team and the search results again either way.
  const { busy, error, setError, run } = useAction(() => Promise.all([reload(), runSearch(query)]));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlayerResult[] | null>(null);
  const [teamName, setTeamName] = useState("");
  // Bumped when a match is rescheduled, so the match list loads its new time.
  const [matchesVersion, setMatchesVersion] = useState(0);
  const frozen = status?.frozen ?? false;
  const banned = user.ban !== null;
  const canForm = !isStaff && !banned && user.discord !== null && !frozen;

  const reload = useCallback(async () => {
    const next = await fetchTeamStatus();
    setStatus(next);
    return next;
  }, []);

  useEffect(() => {
    reload()
      .then((s) => setTeamName(s.sent[0]?.team_name ?? ""))
      .catch((e) => setError(errorMessage(e)));
  }, [reload, setError]);

  const runSearch = useCallback(async (q: string) => {
    setResults(q.trim() ? await searchPlayers(q) : null);
  }, []);

  useEffect(() => {
    const timer = setTimeout(
      () => runSearch(query).catch((e) => setError(errorMessage(e))),
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [query, runSearch, setError]);

  // Staff can't play, but someone promoted after forming a team still sees it.
  const staffOnly = isStaff && status !== null && !status.team;

  return (
    <div className="page team-page">
      <SectionHead
        level="page"
        title="Takımım"
        aside={
          status?.team &&
          !frozen &&
          !banned && (
            <button
              type="button"
              className="pill pill-sm pill-danger"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Takımını dağıtmak istiyor musun? Sen ve takım arkadaşın yeniden takımsız kalırsınız.",
                  )
                ) {
                  run(disbandMyTeam);
                }
              }}
            >
              Takımı Dağıt
            </button>
          )
        }
      />
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      {!status && !error && <p className="status">Yükleniyor…</p>}

      {staffOnly && (
        <p className="team-note">
          Yetkililer (hostlar, map pooler'lar ve hakemler) turnuvayı yönettiği için takıma
          katılamaz. Yayıncılar oynayabilir.
        </p>
      )}

      {status && !staffOnly && (
        <div className="team-body">
          {user.ban && (
            <div className="alert alert-error team-ban-notice" role="status">
              <Icon name="ban" size={20} />
              <div className="team-ban-notice-body">
                <strong className="team-ban-notice-title">Hostlar seni turnuvadan banladı.</strong>
                {user.ban.reason && (
                  <span className="team-ban-notice-reason">Sebep: {user.ban.reason}</span>
                )}
                <span className="team-ban-notice-effects">
                  Takım kuramaz, takımını değiştiremez, eleme lobisine katılamaz ve maç saati
                  öneremezsin.
                </span>
              </div>
            </div>
          )}
          <RankSummary status={status} />
          {frozen && (
            <p className="team-note">
              Hostlar takımları dondurdu, artık takım kurulamaz veya değiştirilemez.
            </p>
          )}
          {!user.discord && !status.team && !frozen && !banned && (
            <p className="team-note team-discord-notice">
              Davet göndermek ve kabul etmek için Discord hesabını bağla.
              <Link to="/discord" className="pill pill-sm team-discord-link">
                <DiscordMark />
                Discord Bağla
              </Link>
            </p>
          )}

          {status.team ? (
            <>
              {status.team.rank_warning && (
                <p className="alert alert-error team-rank-warning" role="status">
                  {status.team.rank_warning === "over_limit"
                    ? `Rank güncellemesinden sonra takımın değeri ${formatTeamValue(status.team.team_value)} oldu ve ${formatTeamValue(status.limit)} limitini aşıyor.`
                    : "Takımdan birinin artık rank'ı yok (restrict ya da ban olabilir), bu yüzden takım limite göre kontrol edilemiyor."}{" "}
                  Hostlar bilgilendirildi.
                </p>
              )}
              <LeftDiscordNotice team={status.team} left={status.left_discord} myId={user.id} />
              <MyTeam
                team={status.team}
                readOnly={frozen || banned}
                busy={busy}
                run={run}
                onError={setError}
              />
              <QualifierInfo teamId={status.team.id} canJoin={!banned} onError={setError} />
              <section className="team-section" aria-labelledby="team-matches">
                <SectionHead level="sub" id="team-matches" title="Maçlar" />
                <div className="team-section-body">
                  <TeamMatches key={matchesVersion} teamId={status.team.id} timeNote={false} />
                  <LocalTimeNote subject="saatler" />
                </div>
              </section>
              <section className="team-section team-reschedules" aria-label="Maç saatini değiştir">
                <SectionHead level="sub" title="Maç Saatini Değiştir" />
                <div className="team-section-body">
                  <MatchReschedules
                    onRescheduled={() => setMatchesVersion((v) => v + 1)}
                    onError={setError}
                  />
                </div>
              </section>
            </>
          ) : (
            <>
              {!frozen && !banned && (
                <section className="team-section" aria-labelledby="team-invite">
                  <SectionHead id="team-invite" title="Davet et" />
                  <div className="team-invite-form">
                    <label className="team-name-field">
                      <span className="team-name-label">Takım Adı</span>
                      <input
                        className="input team-pill-input"
                        placeholder="Takım Adı"
                        maxLength={TEAM_NAME_MAX}
                        value={teamName}
                        onChange={(e) => setTeamName(e.target.value)}
                      />
                    </label>
                    <input
                      className="input team-pill-input team-search"
                      type="search"
                      placeholder="osu! kullanıcı adıyla ara"
                      aria-label="Oyuncu ara"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <p className="team-name-hint">
                    Takım adı her davetle birlikte gönderilir. Takım kurulduktan sonra ikiniz de
                    değiştirebilirsiniz.
                  </p>
                  {results?.length === 0 && <p className="status">Oyuncu bulunamadı.</p>}
                  {results && results.length > 0 && (
                    <InviteRows>
                      {results.map((p) => (
                        <InviteRow
                          key={p.id}
                          player={p}
                          eligibility={p.eligibility}
                          teamValue={p.team_value}
                          actions={
                            p.invite_received ? (
                              <span className="pill pill-sm pill-navy">Seni davet etti</span>
                            ) : p.invite_sent ? (
                              <span className="pill pill-sm pill-navy">Davet gönderildi</span>
                            ) : (
                              <button
                                type="button"
                                className="pill pill-primary team-invite-button"
                                disabled={
                                  busy ||
                                  !canForm ||
                                  !teamName.trim() ||
                                  p.eligibility !== "eligible"
                                }
                                title={teamName.trim() ? undefined : "Önce takımına bir ad ver"}
                                onClick={() => run(() => sendInvite(p.id, teamName))}
                              >
                                Davet et
                              </button>
                            )
                          }
                        />
                      ))}
                    </InviteRows>
                  )}
                </section>
              )}
              <InviteList
                title="Gelen Davetler"
                empty="Henüz kimse seni davet etmedi."
                invites={status.received}
                actions={(invite) => (
                  <>
                    <button
                      type="button"
                      className="pill pill-danger team-round"
                      disabled={busy}
                      aria-label="Reddet"
                      title="Reddet"
                      onClick={() => run(() => deleteInvite(invite.id))}
                    >
                      <Icon name="close" size={18} />
                    </button>
                    <button
                      type="button"
                      className="pill pill-current team-round"
                      disabled={busy || !canForm || invite.eligibility !== "eligible"}
                      aria-label="Kabul et"
                      title={
                        !user.discord
                          ? "Kabul etmek için Discord hesabını bağla"
                          : invite.eligibility !== "eligible"
                            ? `Bu takım kurulamaz: ${ELIGIBILITY_LABELS[invite.eligibility].toLocaleLowerCase("tr-TR")}`
                            : "Kabul et"
                      }
                      onClick={() => run(() => acceptInvite(invite.id))}
                    >
                      <Icon name="checkBold" size={18} />
                    </button>
                  </>
                )}
              />
              <InviteList
                title="Gönderilen Davetler"
                empty="Henüz kimseyi davet etmedin."
                invites={status.sent}
                actions={(invite) => (
                  <button
                    type="button"
                    className="pill pill-danger team-round"
                    disabled={busy}
                    aria-label="Daveti iptal et"
                    title="Daveti iptal et"
                    onClick={() => run(() => deleteInvite(invite.id))}
                  >
                    <Icon name="close" size={18} />
                  </button>
                )}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface MyTeamProps {
  team: Team;
  /** Frozen teams, or a banned player: only shown, nothing to change. */
  readOnly: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<unknown>;
  onError: (message: string) => void;
}

function MyTeam({ team, readOnly, busy, run, onError }: MyTeamProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  if (readOnly) return <TeamPlate team={team} size="lg" value={<TeamValueLine team={team} />} />;

  function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > BANNER_MAX_BYTES) {
      onError("Banner en fazla 2 MB olabilir.");
      return;
    }
    run(() => uploadMyBanner(file));
  }

  return (
    <div className="my-team">
      <TeamPlate
        team={team}
        size="lg"
        value={<TeamValueLine team={team} />}
        name={
          <InlineEdit
            value={team.name}
            onSave={(name) => run(() => renameMyTeam(name))}
            label="Takımı yeniden adlandır"
            maxLength={TEAM_NAME_MAX}
          />
        }
      >
        <span className="my-team-banner-actions">
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="pill pill-sm my-team-upload"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            title="PNG, JPEG, GIF veya WebP, en fazla 2 MB; 3:1 oranında kırpılır"
          >
            <Icon name="upload" size={14} />
            {team.banner_url ? "Banner'ı değiştir" : "Banner ekle"}
          </button>
          {team.banner_url && (
            <button
              type="button"
              className="pill pill-sm pill-navy"
              disabled={busy}
              onClick={() => run(removeMyBanner)}
            >
              Kaldır
            </button>
          )}
        </span>
      </TeamPlate>
      <p className="team-name-hint my-team-hint">
        Banner en fazla 2 MB boyutunda PNG, JPEG, GIF veya WebP olmalı; 3:1 oranında kırpılır.
        Hareketli GIF'ler hareketli kalır (en fazla 300 kare); hareketli WebP'nin yalnızca ilk
        karesi kullanılır.
      </p>
    </div>
  );
}

/** The plate's value pill on /team: the team's value only; the meter above carries the limit. */
function TeamValueLine({ team }: { team: Team }) {
  return <>{formatTeamValue(team.team_value)}</>;
}

interface QualifierInfoProps {
  teamId: string;
  /** A banned player can't join a lobby, so they aren't pointed at one. */
  canJoin: boolean;
  onError: (message: string) => void;
}

// The team's qualifier lobby, until its match is concluded.
function QualifierInfo({ teamId, canJoin, onError }: QualifierInfoProps) {
  const [qualifiers, setQualifiers] = useState<PublicQualifiers | null>(null);

  const load = useCallback(() => {
    fetchPublicQualifiers()
      .then(setQualifiers)
      .catch((e) => onError(errorMessage(e)));
  }, [onError]);

  useEffect(load, [load, teamId]);

  if (!qualifiers) return null;
  const lobby = qualifiers.lobbies.find((l) => l.teams.some((t) => t.id === teamId));
  if (!lobby) {
    if (!canJoin) return null;
    return (
      <p className="muted team-name-hint">
        Eleme lobinizi <Link to="/qualifiers">Elemeler</Link> sayfasından seçebilirsiniz.
      </p>
    );
  }
  if (lobby.concluded_at) return null;

  return (
    <section className="team-section" aria-label="Eleme lobin">
      <SectionHead level="sub" title="Qualifier Lobin" />
      <div className="team-section-body">
        <LobbyCapsule
          lobby={lobby}
          capacity={qualifiers.capacity}
          myTeamId={teamId}
          onStart={load}
        />
      </div>
    </section>
  );
}

/**
 * Where the player stands against the team value limit: the team's value on a meter once it's
 * formed, otherwise the best rank a teammate may have.
 */
function RankSummary({ status }: { status: TeamStatus }) {
  const value = status.team?.team_value ?? null;
  if (status.team && value !== null) {
    const over = value > status.limit;
    return (
      <section className={over ? "team-limit is-over" : "team-limit"} aria-label="Takım değeri">
        <p className="pill team-limit-figures num">
          <span className="sr-only">Takım değeri </span>
          {formatTeamValue(value)} / {formatTeamValue(status.limit)}
        </p>
        <div
          className="team-limit-meter"
          role="meter"
          aria-label="Takım değerinin limite oranı"
          aria-valuemin={0}
          aria-valuemax={status.limit}
          aria-valuenow={Math.round(value)}
        >
          <span style={{ width: `${Math.min(100, (value / status.limit) * 100)}%` }} />
        </div>
      </section>
    );
  }

  return (
    <section className="team-limit-intro" aria-label="Takım değeri limiti">
      {status.global_rank && status.min_partner_rank ? (
        <>
          <p className="team-limit-line">
            Takım arkadaşının olabileceği en yüksek rank{" "}
            <strong className="team-limit-rank num">{formatRank(status.min_partner_rank)}</strong>
          </p>
          <p className="team-limit-note">
            Rank'ın {formatRank(status.global_rank)}
            {status.badge_count > 0 && `, ${status.badge_count} turnuva badge'in var`}. İkinizin
            takım değeri {formatTeamValue(status.limit)} limitini aşmamalı. Badge'i olan bir takım
            arkadaşının rank'ı bundan daha geride olmalı.
          </p>
        </>
      ) : (
        <p className="team-limit-line">Global rank'ın olmadığı için takım kuramazsın.</p>
      )}
    </section>
  );
}

/** The invite rows' frame: a frost rule with "İkinizin Takım Değeri" over the value column. */
function InviteRows({ children }: { children: ReactNode }) {
  return (
    <div className="invite-rows">
      <div className="invite-rows-head" aria-hidden="true">
        <span className="pill pill-navy">İkinizin Takım Değeri</span>
      </div>
      <ul>{children}</ul>
    </div>
  );
}

interface InviteRowProps {
  player: PlayerResult | Invite["player"];
  eligibility: Invite["eligibility"];
  teamValue: number | null;
  teamName?: string;
  actions: ReactNode;
}

/** One player to team up with: the sparkle, their avatar in its pill frame, name and rank, the
 *  invite's team name, what the two of you would be worth, and the round actions. */
function InviteRow({ player, eligibility, teamValue, teamName, actions }: InviteRowProps) {
  return (
    <li className="invite-row">
      <span className="invite-row-mark" aria-hidden="true" />
      <a
        className="invite-row-player"
        href={`https://osu.ppy.sh/users/${player.osu_id}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span className="invite-row-avatar">
          {player.avatar_url && <img src={player.avatar_url} alt="" loading="lazy" />}
        </span>
        <span className="invite-row-name">{player.username}</span>
        <span className="invite-row-rank num">
          ({formatRank(player.global_rank)}
          {formatBadges(player.badge_count)})
        </span>
      </a>
      <span className="invite-row-team">
        {teamName && <span className="pill pill-navy">{teamName}</span>}
      </span>
      <span className="invite-row-value">
        <span className="num">{formatTeamValue(teamValue)}</span>
        {eligibility !== "eligible" && (
          <span className={eligibilityBadgeClass(eligibility)}>
            {ELIGIBILITY_LABELS[eligibility]}
          </span>
        )}
      </span>
      <span className="invite-row-actions">{actions}</span>
    </li>
  );
}

interface InviteListProps {
  title: string;
  empty: string;
  invites: Invite[];
  actions: (invite: Invite) => ReactNode;
}

function InviteList({ title, empty, invites, actions }: InviteListProps) {
  return (
    <section className="team-section">
      <SectionHead
        level="sub"
        title={title}
        lead={
          invites.length > 0 && <span className="pill pill-sm pill-navy num">{invites.length}</span>
        }
      />
      <div className="team-section-body">
        {invites.length === 0 ? (
          <p className="status">{empty}</p>
        ) : (
          <InviteRows>
            {invites.map((invite) => (
              <InviteRow
                key={invite.id}
                player={invite.player}
                eligibility={invite.eligibility}
                teamValue={invite.team_value}
                teamName={invite.team_name}
                actions={actions(invite)}
              />
            ))}
          </InviteRows>
        )}
      </div>
    </section>
  );
}
