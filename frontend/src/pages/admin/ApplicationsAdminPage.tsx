import { useCallback, useEffect, useMemo, useState } from "react";
import { acceptApplication, fetchApplications, rejectApplication } from "../../api/applications";
import { errorMessage } from "../../api/client";
import type { AdminApplication, ApplicationBlock, PlayerStanding, Role } from "../../api/types";
import { PLAYER_LABEL, ROLE_LABELS } from "../../auth/roles";
import { DiscordMark } from "../../components/DiscordMark";
import { DiscordMention } from "../../components/DiscordMention";
import { ErrorAlert } from "../../components/ErrorAlert";
import { Icon } from "../../components/Icon";
import { StatusChip } from "../../components/StatusChip";
import { formatDateTime, formatRank, formatShortMatchTime } from "../../lib/format";
import { useAction } from "../../lib/useAction";
import { usePageTitle } from "../../lib/usePageTitle";
import { RELOAD_DELAY_MS, useLive } from "../../live/LiveContext";
import "./ApplicationsAdminPage.css";

/** The roles open to applications, in the order the filter lists them. */
const APPLICABLE: Role[] = ["referee", "streamer", "pool_tester", "custom_mapper", "commentator"];

type View = "pending" | "decided";

const STANDING_LABELS: Record<PlayerStanding, string> = {
  no_team: "Takımsız",
  playing: "Turnuvada",
  eliminated: "Elendi",
};

/** Why accepting can't go through now, as the host reads it. */
const BLOCK_TEXT: Record<ApplicationBlock, string> = {
  still_playing: "Takımı hâlâ turnuvada; elenince kabul edilebilir.",
  in_team: "Bir takımda; custom mapper'lar takımda olamaz.",
  not_applicable: "Bu role başvuru alınmıyor.",
};

/**
 * Host-only. The staff applications: who applied for which role, where they stand as a player and
 * what they wrote, with accept (which gives them the role) and reject, each telling the applicant.
 * The waiting ones come first, in the order they arrived.
 */
export function ApplicationsAdminPage() {
  usePageTitle("Başvurular · Yönetim");
  const [apps, setApps] = useState<AdminApplication[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>("pending");
  const [role, setRole] = useState<Role | "">("");

  const load = useCallback(async () => {
    setApps(await fetchApplications());
    setLoadError(null);
  }, []);
  const { busy, error, setError, run } = useAction(load);

  useEffect(() => {
    load().catch((e) => setLoadError(errorMessage(e)));
  }, [load]);

  // A new application (or one taken back) reaches every host as a notification.
  const { subscribe } = useLive();
  useEffect(() => {
    let timer: number | undefined;
    const off = subscribe((event) => {
      if (event.type !== "notifications") return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => load().catch(() => {}), RELOAD_DELAY_MS);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [subscribe, load]);

  const pending = useMemo(() => apps?.filter((a) => a.status === "pending") ?? [], [apps]);
  const decided = useMemo(() => apps?.filter((a) => a.status !== "pending") ?? [], [apps]);
  const shown = (view === "pending" ? pending : decided).filter((a) => !role || a.role === role);

  function reject(app: AdminApplication) {
    if (
      window.confirm(
        `${app.username} kullanıcısının ${ROLE_LABELS[app.role]} başvurusu reddedilsin mi? Kendisine bildirim gider.`,
      )
    ) {
      run(() => rejectApplication(app.id));
    }
  }

  return (
    <section className="panel">
      <div className="page-header">
        <h1>Başvurular</h1>
        {apps && <span className="badge">{pending.length}</span>}
        <div className="page-header-aside">
          <div className="apps-views" role="group" aria-label="Gösterilen başvurular">
            {(
              [
                ["pending", "Bekleyen", pending.length],
                ["decided", "Cevaplanan", decided.length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className="apps-view"
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {label}
                <span className="apps-view-count">{count}</span>
              </button>
            ))}
          </div>
          <select
            className="select select-sm"
            value={role}
            aria-label="Rol"
            onChange={(e) => setRole(e.target.value as Role | "")}
          >
            <option value="">Bütün roller</option>
            {APPLICABLE.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ErrorAlert
        message={loadError ?? error}
        onDismiss={() => {
          setLoadError(null);
          setError(null);
        }}
      />
      {!apps && !loadError && <p className="status">Yükleniyor…</p>}

      {apps &&
        (shown.length === 0 ? (
          <p className="apps-empty">
            {view === "pending" ? "Bekleyen başvuru yok." : "Cevaplanmış başvuru yok."}
            {role && " (bu rol için)"}
          </p>
        ) : (
          <div className="apps-sheet">
            <div className="apps-head" aria-hidden="true">
              <span>Başvuran</span>
              <span>Rol</span>
              <span>Oyuncu olarak</span>
              <span>Mesaj</span>
              <span className="apps-head-actions">{view === "pending" ? "Karar" : "Sonuç"}</span>
            </div>
            <ul className="apps-list">
              {shown.map((app) => (
                <ApplicationRow
                  key={app.id}
                  app={app}
                  busy={busy}
                  onAccept={() => run(() => acceptApplication(app.id))}
                  onReject={() => reject(app)}
                />
              ))}
            </ul>
          </div>
        ))}
    </section>
  );
}

interface RowProps {
  app: AdminApplication;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
}

function ApplicationRow({ app, busy, onAccept, onReject }: RowProps) {
  const leftServer = app.discord_username && app.in_guild === false;
  const otherRoles = app.roles.filter((r) => r !== app.role);
  const holds = app.roles.includes(app.role);

  return (
    <li className={`apps-row is-${app.status}`}>
      <div className="apps-who">
        <img
          className="apps-avatar"
          src={app.avatar_url}
          alt=""
          width={40}
          height={40}
          loading="lazy"
        />
        <div className="apps-who-text">
          <span className="apps-name-line">
            <a
              className="apps-name"
              href={`https://osu.ppy.sh/users/${app.osu_id}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {app.username}
            </a>
            <span className="apps-rank">{formatRank(app.global_rank)}</span>
            {app.country_code && app.country_code !== "TR" && (
              <span className="apps-country">{app.country_code}</span>
            )}
          </span>
          <span className={`apps-discord ${leftServer ? "is-left" : ""}`}>
            <DiscordMark size={14} />
            <DiscordMention player={app} fallback="Discord bağlı değil" />
            {leftServer && <span className="apps-flag">sunucuda değil</span>}
          </span>
        </div>
      </div>

      <div className="apps-role">
        <span className="apps-role-name">{ROLE_LABELS[app.role]}</span>
        <span className="apps-role-now">
          {holds && app.status === "pending"
            ? "Bu rol zaten verilmiş"
            : otherRoles.length > 0
              ? `Şu an: ${otherRoles.map((r) => ROLE_LABELS[r]).join(", ")}`
              : `Şu an: ${PLAYER_LABEL}`}
        </span>
      </div>

      <div className="apps-standing">
        <span className={`apps-standing-state is-${app.standing}`}>
          {STANDING_LABELS[app.standing]}
        </span>
        {app.team_name && <span className="apps-team">{app.team_name}</span>}
        {app.banned && (
          <span className="apps-flag">
            <Icon name="ban" size={12} />
            Banlı
          </span>
        )}
      </div>

      <div className="apps-message">
        <p className="apps-message-text">{app.message}</p>
        <span className="apps-when" title={formatDateTime(app.created_at)}>
          {formatShortMatchTime(app.created_at)}
        </span>
      </div>

      <div className="apps-actions">
        {app.status === "pending" ? (
          <>
            <div className="apps-buttons">
              <button
                type="button"
                className="btn btn-sm apps-accept"
                disabled={busy || !!app.blocked}
                onClick={onAccept}
              >
                <Icon name="check" size={14} />
                Kabul et
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={onReject}
              >
                <Icon name="close" size={14} />
                Reddet
              </button>
            </div>
            {app.blocked && <span className="apps-blocked">{BLOCK_TEXT[app.blocked]}</span>}
          </>
        ) : (
          <>
            <StatusChip state={app.status === "accepted" ? "done" : "due"}>
              {app.status === "accepted" ? "Kabul edildi" : "Reddedildi"}
            </StatusChip>
            <span className="apps-decided">
              {app.decided_by_username ?? "Silinmiş host"}
              {app.decided_at && ` · ${formatShortMatchTime(app.decided_at)}`}
            </span>
          </>
        )}
      </div>
    </li>
  );
}
