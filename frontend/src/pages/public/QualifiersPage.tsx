import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../../api/client";
import { useAction } from "../../lib/useAction";
import { fetchPublicQualifiers, joinLobby, leaveLobby } from "../../api/matches";
import type { Lobby, PublicQualifiers } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { canPlay } from "../../auth/roles";
import { ErrorAlert } from "../../components/ErrorAlert";
import { LocalTimeNote } from "../../components/LocalTimeNote";
import { Icon } from "../../components/Icon";
import { LobbyCapsule } from "../../components/LobbyCapsule";
import { SectionHead } from "../../components/SectionHead";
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
          <Icon name="checkBold" size={26} className="lobby-join-check" />
          <Icon name="close" size={22} className="lobby-join-leave" />
        </button>
      ) : (
        <span
          className="pill lobby-join is-mine"
          aria-label="Takımın bu lobide"
          title="Takımın bu lobide"
        >
          <Icon name="checkBold" size={26} />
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
        <Icon name="plusBold" size={24} className="lobby-join-plus" />
      </button>
    );
  }

  return (
    <div className="page qualifiers-page">
      <SectionHead
        level="page"
        title="Qualifier Lobileri"
        underRule={
          lobbies && lobbies.length > 0 ? <LocalTimeNote subject="lobi saatleri" /> : undefined
        }
      />
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      {!data && !error && <p className="status">Yükleniyor…</p>}
      {data && !myTeamId && canPlay(user) && (
        <p className="qualifiers-hint">
          Lobi seçmek için önce bir <Link to="/team">takım kur</Link>.
        </p>
      )}

      {lobbies?.length === 0 && <p className="status">Henüz eleme lobisi açılmadı.</p>}
      {lobbies && lobbies.length > 0 && (
        <div
          className="lobby-capsule-list qualifiers-lobbies"
          style={{ "--cols": Math.ceil((data!.capacity + 1) / 2) } as CSSProperties}
        >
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
