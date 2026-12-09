import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../../api/client";
import { useAction } from "../../lib/useAction";
import { fetchPublicQualifiers, joinLobby, leaveLobby } from "../../api/matches";
import type { Lobby, PublicQualifiers } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { canPlay } from "../../auth/roles";
import { Countdown } from "../../components/Countdown";
import { ErrorAlert } from "../../components/ErrorAlert";
import { LocalTimeNote } from "../../components/LocalTimeNote";
import { Icon } from "../../components/Icon";
import { LobbyCapsule } from "../../components/LobbyCapsule";
import { formatMatchTime } from "../../lib/format";
import { usePageTitle } from "../../lib/usePageTitle";
import "./QualifiersPage.css";

export function QualifiersPage() {
  usePageTitle("Qualifier");
  const { user } = useAuth();
  const [data, setData] = useState<PublicQualifiers | null>(null);
  const { busy, error, setError, run } = useAction(() => reload());

  const reload = useCallback(async () => setData(await fetchPublicQualifiers()), []);

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [reload, setError]);

  const lobbies = data?.lobbies;
  const myTeamId = data?.my_team_id ?? null;
  const myLobby =
    (myTeamId ? lobbies?.find((l) => l.teams.some((t) => t.id === myTeamId)) : undefined) ?? null;
  // Once their lobby has started a team stays where it is.
  const canMove = myTeamId !== null && (!myLobby || myLobby.open);

  function lobbyActions(lobby: Lobby) {
    if (!myTeamId) return undefined;
    if (lobby === myLobby) {
      // The check says the team is in; on hover it turns into leaving.
      return lobby.open ? (
        <button
          type="button"
          className="pill lobby-join is-mine"
          disabled={busy}
          aria-label="Takımın bu lobide: lobiden ayrıl"
          title="Lobiden ayrıl"
          onClick={() => run(leaveLobby)}
        >
          <Icon name="checkBold" size={20} className="lobby-join-check" />
          <Icon name="close" size={20} className="lobby-join-leave" />
        </button>
      ) : (
        <span
          className="pill lobby-join is-mine"
          aria-label="Takımın bu lobide"
          title="Takımın bu lobide"
        >
          <Icon name="checkBold" size={20} />
        </span>
      );
    }
    if (!canMove || !lobby.open) return undefined;
    const full = lobby.teams.length >= data!.capacity;
    return (
      <button
        type="button"
        className="pill lobby-join"
        disabled={busy || full}
        aria-label={myLobby ? "Bu lobiye geç" : "Bu lobiye katıl"}
        title={full ? "Bu lobi dolu" : myLobby ? "Bu lobiye geç" : "Bu lobiye katıl"}
        onClick={() => run(() => joinLobby(lobby.id))}
      >
        <Icon name="plus" size={22} />
      </button>
    );
  }

  return (
    <div className="page qualifiers-page">
      <div className="page-header">
        <h1>Qualifier Lobileri</h1>
        {data?.pool_stage_id && (
          <div className="page-header-aside">
            <Link to={`/mappool?stage=${data.pool_stage_id}`} className="btn btn-secondary btn-sm">
              Mappool
            </Link>
          </div>
        )}
        {lobbies && lobbies.length > 0 && <LocalTimeNote subject="lobi saatleri" />}
      </div>
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      {!data && !error && <p className="status">Yükleniyor…</p>}

      {data && (myTeamId || canPlay(user)) && (
        <section className={myLobby ? "qualifiers-summary is-mine" : "qualifiers-summary"}>
          {myLobby ? (
            <>
              <p>
                Takımın <strong>Lobi {myLobby.name}</strong> için kayıtlı:{" "}
                {formatMatchTime(myLobby.starts_at)}.{" "}
                {myLobby.open
                  ? "Lobi başlayana kadar sen veya takım arkadaşın başka bir lobiye geçebilirsiniz."
                  : "Lobi başladığı için artık değiştirilemez."}
              </p>
              {myLobby.open && (
                <div className="qualifiers-countdown">
                  <span className="qualifiers-countdown-label">Başlamasına</span>
                  <Countdown to={myLobby.starts_at} className="qualifiers-countdown-time" />
                </div>
              )}
            </>
          ) : myTeamId ? (
            <p>Takımın henüz bir lobiye kayıtlı değil. Aşağıdan size uyan bir lobi seçin.</p>
          ) : (
            <p>
              Lobi seçmek için önce bir <Link to="/team">takım kur</Link>.
            </p>
          )}
        </section>
      )}

      {lobbies?.length === 0 && <p className="status">Henüz eleme lobisi açılmadı.</p>}
      {lobbies && lobbies.length > 0 && (
        <div className="lobby-capsule-grid-wrap">
          {lobbies.map((lobby) => (
            <LobbyCapsule
              key={lobby.id}
              lobby={lobby}
              capacity={data!.capacity}
              myTeamId={myTeamId}
              onStart={() => reload().catch((e) => setError(errorMessage(e)))}
              action={lobbyActions(lobby)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
