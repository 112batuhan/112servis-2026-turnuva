import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { applyForRole, fetchMyApplications, withdrawApplication } from "../../api/applications";
import { linkDiscord } from "../../api/auth";
import { errorMessage } from "../../api/client";
import { englishErrorMessage } from "../../api/errors";
import type {
  ApplicationStatus,
  MyApplications,
  OwnApplication,
  PlayerStanding,
  Role,
  RoleOption,
} from "../../api/types";
import { useAuth, useSignedInUser } from "../../auth/AuthContext";
import { DiscordMark } from "../../components/DiscordMark";
import { ErrorAlert } from "../../components/ErrorAlert";
import { Icon } from "../../components/Icon";
import { StatusChip, type ChipState } from "../../components/StatusChip";
import { readString, writeString } from "../../lib/storage";
import { useAction } from "../../lib/useAction";
import { usePageTitle } from "../../lib/usePageTitle";
import { RELOAD_DELAY_MS, useLive } from "../../live/LiveContext";
import "./ApplyPage.css";

/** The site is Turkish; this page also speaks English, for applicants from abroad. */
type Lang = "tr" | "en";

const LANG_KEY = "apply-lang";
const MESSAGE_MAX = 1000;

/** The standings, as the columns of the role sheet. */
const STANDINGS: PlayerStanding[] = ["no_team", "playing", "eliminated"];

/**
 * Who may hold each role, by standing: the badged tournament rules that backend/src/application.rs
 * enforces (streamers and commentators play; referees and pool testers once they're out; custom
 * mappers never in a team).
 */
const ALLOWED: Partial<Record<Role, Record<PlayerStanding, boolean>>> = {
  referee: { no_team: true, playing: false, eliminated: true },
  streamer: { no_team: true, playing: true, eliminated: true },
  pool_tester: { no_team: true, playing: false, eliminated: true },
  custom_mapper: { no_team: true, playing: false, eliminated: false },
  commentator: { no_team: true, playing: true, eliminated: true },
};

const COPY = {
  tr: {
    title: "Ekibe katıl",
    lead: "112servis 2026 ekibinde bir rol için başvur. Hostlar her başvuruyu okuyup cevaplar; kararı sitede bildirim olarak alırsın.",
    language: "Dil",
    roleNames: {
      referee: "Hakem",
      streamer: "Yayıncı",
      pool_tester: "Pool Tester",
      custom_mapper: "Custom Mapper",
      commentator: "Yorumcu",
    } as Partial<Record<Role, string>>,
    roleAs: {
      referee: "Hakem olarak başvur",
      streamer: "Yayıncı olarak başvur",
      pool_tester: "Pool tester olarak başvur",
      custom_mapper: "Custom mapper olarak başvur",
      commentator: "Yorumcu olarak başvur",
    } as Partial<Record<Role, string>>,
    roleDescriptions: {
      referee:
        "Maç odalarını sitenin hakem sayfasından yönetir: odayı açar, ban ve pickleri takip eder, skoru kaydeder.",
      streamer: "Maçları turnuva yayınında canlı yayınlar.",
      pool_tester:
        "Her stage'in poolunu yayınlanmadan önce oynar, zorluk ve denge hakkında geri bildirim verir.",
      custom_mapper: "Turnuvanın poolları için özel map yapar.",
      commentator: "Yayınlarda maçları yorumlar.",
    } as Partial<Record<Role, string>>,
    sheetHead: "Rol",
    sheetCaption: "Kim hangi rolü alabilir",
    standings: { no_team: "Takımsız", playing: "Oynuyor", eliminated: "Elendi" },
    you: "sen",
    allowed: "alabilir",
    notAllowed: "alamaz",
    rules: [
      "Yayıncılar, yorumcular ve grafik tasarımcılar turnuvada oynayabilir.",
      "Elenen oyuncular hakem, mappool test oyuncusu ve/veya replay hazırlayıcısı olabilir.",
      "Bunların dışında bir rolü olan ekip üyeleri, badge'li bir turnuvada oynayamaz.",
    ],
    standingLine: (s: PlayerStanding, team: string | null) =>
      s === "no_team"
        ? "Bir takımda değilsin."
        : s === "playing"
          ? `${team} ile turnuvadasın.`
          : `${team} turnuvadan elendi.`,
    states: {
      held: "Sende",
      pending: "İnceleniyor",
      still_playing: "Elenince",
      in_team: "Takımdayken olmaz",
      not_applicable: "Kapalı",
    },
    messageHead: "Mesajın",
    messageHint:
      "Kendini hostlara tanıt: bu rolü neden istiyorsun, daha önce nerede yaptın, ne zaman müsaitsin?",
    pickFirst: "Önce bir rol seç.",
    writeFirst: "Hostlara birkaç cümle yaz.",
    apply: "Başvur",
    sending: "Gönderiliyor…",
    sent: "Başvurun hostlara iletildi. Karar verildiğinde bildirim alacaksın.",
    nothingOpen: "Şu an başvurabileceğin bir rol yok.",
    discordMissingTitle: "Başvurmak için Discord hesabını bağla",
    discordMissingBody:
      "Ekip turnuvanın Discord sunucusunda çalışır; başvurular yalnızca sunucudaki hesaplardan alınır.",
    discordMissingAction: "Discord'u bağla",
    discordLeftTitle: "Turnuvanın Discord sunucusunda değilsin",
    discordLeftBody: (name: string) =>
      `@${name} bağlı ama sunucudan ayrılmışsın. Yeniden bağlarsan seni sunucuya geri ekleriz.`,
    discordLeftAction: "Yeniden bağla",
    discordOk: (name: string) => `Discord: @${name}`,
    bannedTitle: "Turnuvadan banlandın",
    bannedBody: "Banlıyken ekibe başvuramazsın.",
    hostTitle: "Hostlar başvurmaz",
    hostBody:
      "Rolleri kendin Kullanıcılar sayfasından verirsin; gelen başvurular Başvurular sayfasında.",
    hostAction: "Başvurulara git",
    historyHead: "Başvuruların",
    historyEmpty: "Henüz başvurmadın.",
    status: { pending: "İnceleniyor", accepted: "Kabul edildi", rejected: "Kabul edilmedi" },
    appliedOn: (d: string) => `${d} başvurdun`,
    decidedOn: (d: string) => `${d} cevaplandı`,
    withdraw: "Geri çek",
    withdrawConfirm: "Bu başvuruyu geri çekmek istiyor musun? Hostlara gelen bildirimi de silinir.",
    loading: "Yükleniyor…",
    dismiss: "Hatayı kapat",
  },
  en: {
    title: "Join the staff",
    lead: "Apply for a role on the 112servis 2026 staff. The hosts read and answer every application, and you'll get their decision as a notification on the site.",
    language: "Language",
    roleNames: {
      referee: "Referee",
      streamer: "Streamer",
      pool_tester: "Pool Tester",
      custom_mapper: "Custom Mapper",
      commentator: "Commentator",
    } as Partial<Record<Role, string>>,
    roleAs: {
      referee: "Apply as referee",
      streamer: "Apply as streamer",
      pool_tester: "Apply as pool tester",
      custom_mapper: "Apply as custom mapper",
      commentator: "Apply as commentator",
    } as Partial<Record<Role, string>>,
    roleDescriptions: {
      referee:
        "Runs match rooms from the site's referee page: opens the room, follows bans and picks, records the score.",
      streamer: "Broadcasts matches live on the tournament stream.",
      pool_tester:
        "Plays each stage's pool before it's published and reports on its difficulty and balance.",
      custom_mapper: "Makes custom maps for the tournament's pools.",
      commentator: "Commentates matches on the broadcasts.",
    } as Partial<Record<Role, string>>,
    sheetHead: "Role",
    sheetCaption: "Who can hold which role",
    standings: { no_team: "No team", playing: "Playing", eliminated: "Out" },
    you: "you",
    allowed: "can",
    notAllowed: "can't",
    rules: [
      "Streamers, commentators and graphic designers may play in the tournament.",
      "Eliminated players may be enlisted as referees, mappool playtesters and/or replay creators.",
      "Staff with any role not listed here may not play in a badged tournament.",
    ],
    standingLine: (s: PlayerStanding, team: string | null) =>
      s === "no_team"
        ? "You're not in a team."
        : s === "playing"
          ? `You're in the tournament with ${team}.`
          : `${team} is out of the tournament.`,
    states: {
      held: "Yours",
      pending: "Under review",
      still_playing: "Once you're out",
      in_team: "Not in a team",
      not_applicable: "Closed",
    },
    messageHead: "Your message",
    messageHint:
      "Introduce yourself to the hosts: why this role, where you've done it before, when you're available.",
    pickFirst: "Pick a role first.",
    writeFirst: "Write the hosts a few sentences.",
    apply: "Apply",
    sending: "Sending…",
    sent: "Your application is with the hosts. You'll get a notification when they decide.",
    nothingOpen: "There's no role you can apply for right now.",
    discordMissingTitle: "Link your Discord account to apply",
    discordMissingBody:
      "The staff works in the tournament's Discord server, so applications only come from accounts in it.",
    discordMissingAction: "Link Discord",
    discordLeftTitle: "You're not in the tournament's Discord server",
    discordLeftBody: (name: string) =>
      `@${name} is linked, but you've left the server. Link it again and we'll add you back.`,
    discordLeftAction: "Link again",
    discordOk: (name: string) => `Discord: @${name}`,
    bannedTitle: "You're banned from the tournament",
    bannedBody: "You can't apply to the staff while banned.",
    hostTitle: "Hosts don't apply",
    hostBody:
      "You give roles yourself on the Users page; applications arrive on the Applications page.",
    hostAction: "Go to applications",
    historyHead: "Your applications",
    historyEmpty: "You haven't applied yet.",
    status: { pending: "Under review", accepted: "Accepted", rejected: "Not accepted" },
    appliedOn: (d: string) => `Applied ${d}`,
    decidedOn: (d: string) => `answered ${d}`,
    withdraw: "Withdraw",
    withdrawConfirm: "Withdraw this application? The hosts' notification of it goes too.",
    loading: "Loading…",
    dismiss: "Dismiss error",
  },
};

type Copy = (typeof COPY)[Lang];

const LOCALES: Record<Lang, string> = { tr: "tr-TR", en: "en-GB" };

function formatWhen(iso: string, lang: Lang) {
  return new Date(iso).toLocaleString(LOCALES[lang], {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_CHIP: Record<ApplicationStatus, ChipState> = {
  pending: "waiting",
  accepted: "done",
  rejected: "due",
};

/** The language the page opens in: the last one picked here, else the browser's. */
function initialLang(): Lang {
  const saved = readString(LANG_KEY);
  if (saved === "tr" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en";
}

/**
 * Applying to join the staff, in Turkish or English: the roles open to applications as a ruled
 * sheet that shows who may hold each one (no team, playing, out) with the visitor's own column
 * lit, the message to the hosts, and the visitor's applications with their verdicts.
 */
export function ApplyPage() {
  const user = useSignedInUser();
  const { refresh } = useAuth();
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = COPY[lang];
  usePageTitle(t.title);

  const [mine, setMine] = useState<MyApplications | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    const next = await fetchMyApplications();
    setMine(next);
    setLoadError(null);
    // A role taken meanwhile (applied in another tab, a verdict, a team going out) stops being picked.
    setRole((r) => (r && next.roles.some((o) => o.role === r && o.state === "open") ? r : null));
  }, []);

  const describe = lang === "en" ? englishErrorMessage : errorMessage;
  const { busy, error, setError, run } = useAction(
    () => Promise.all([load(), refresh()]),
    describe,
  );

  useEffect(() => {
    load().catch((e) => setLoadError(describe(e)));
    // The first load only; a language switch doesn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // A verdict (or a withdrawal in another tab) arrives as a notification; the roles may have
  // changed with it.
  const { subscribe } = useLive();
  useEffect(() => {
    let timer: number | undefined;
    const off = subscribe((event) => {
      if (event.type !== "notifications") return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        load().catch(() => {});
        refresh();
      }, RELOAD_DELAY_MS);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [subscribe, load, refresh]);

  function switchLang(next: Lang) {
    setLang(next);
    writeString(LANG_KEY, next);
    setError(null);
  }

  const isHost = user.roles.includes("host");
  const banned = !!user.ban;
  const discordMissing = !user.discord;
  const discordLeft = user.discord?.in_guild === false;
  const canSubmit = !isHost && !banned && !discordMissing && !discordLeft;
  const trimmed = message.trim();
  const anyOpen = mine?.roles.some((o) => o.state === "open") ?? false;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!role || !trimmed) return;
    setSent(false);
    const done = await run(() => applyForRole(role, trimmed));
    if (done) {
      setMessage("");
      setRole(null);
      setSent(true);
    }
  }

  function withdraw(app: OwnApplication) {
    if (!window.confirm(t.withdrawConfirm)) return;
    setSent(false);
    run(() => withdrawApplication(app.id));
  }

  const hintId = useId();
  const counterId = useId();
  const blockReason = !role ? t.pickFirst : !trimmed ? t.writeFirst : null;

  return (
    <div className="page apply-page" lang={lang}>
      <div className="page-header">
        <h1>{t.title}</h1>
        <div className="page-header-aside">
          <div className="apply-lang" role="group" aria-label={t.language}>
            {(["tr", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                className="apply-lang-option"
                aria-pressed={lang === l}
                lang={l}
                onClick={() => switchLang(l)}
              >
                {l === "tr" ? "Türkçe" : "English"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="apply-lead">{t.lead}</p>

      <ErrorAlert message={loadError} onDismiss={() => setLoadError(null)} />

      {banned ? (
        <Notice tone="danger" title={t.bannedTitle} body={t.bannedBody} />
      ) : isHost ? (
        <Notice
          tone="quiet"
          title={t.hostTitle}
          body={t.hostBody}
          action={
            <Link to="/admin/applications" className="btn btn-secondary btn-sm">
              {t.hostAction}
            </Link>
          }
        />
      ) : discordMissing ? (
        <Notice
          tone="warning"
          title={t.discordMissingTitle}
          body={t.discordMissingBody}
          action={
            <button type="button" className="btn btn-discord btn-sm" onClick={linkDiscord}>
              <DiscordMark size={16} />
              {t.discordMissingAction}
            </button>
          }
        />
      ) : discordLeft ? (
        <Notice
          tone="warning"
          title={t.discordLeftTitle}
          body={t.discordLeftBody(user.discord!.username)}
          action={
            <button type="button" className="btn btn-discord btn-sm" onClick={linkDiscord}>
              <DiscordMark size={16} />
              {t.discordLeftAction}
            </button>
          }
        />
      ) : null}

      {!mine && !loadError && <p className="status">{t.loading}</p>}

      {mine && (
        <form className="apply-layout" onSubmit={submit}>
          <section className="apply-sheet" aria-labelledby="apply-sheet-head">
            <RoleSheet
              t={t}
              mine={mine}
              role={role}
              disabled={!canSubmit || busy}
              onPick={(r) => {
                setRole(r);
                setSent(false);
              }}
            />
            <div className="apply-rules">
              <h3>{t.sheetCaption}</h3>
              <ol>
                {t.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ol>
            </div>
          </section>

          <div className="apply-side">
            {canSubmit && (
              <section className="apply-compose" aria-labelledby="apply-compose-head">
                <header className="apply-section-head">
                  <h2 id="apply-compose-head">{t.messageHead}</h2>
                  {user.discord && (
                    <span className="apply-discord">
                      <DiscordMark size={14} />
                      {t.discordOk(user.discord.username)}
                    </span>
                  )}
                </header>
                {anyOpen ? (
                  <>
                    <p className="apply-hint" id={hintId}>
                      {t.messageHint}
                    </p>
                    <textarea
                      className="input apply-message"
                      value={message}
                      maxLength={MESSAGE_MAX}
                      rows={8}
                      aria-label={t.messageHead}
                      aria-describedby={`${hintId} ${counterId}`}
                      onChange={(e) => {
                        setMessage(e.target.value);
                        setSent(false);
                      }}
                    />
                    <div className="apply-submit-row">
                      <span
                        className={`apply-counter ${message.length >= MESSAGE_MAX ? "is-full" : ""}`}
                        id={counterId}
                      >
                        {message.length}/{MESSAGE_MAX}
                      </span>
                      {blockReason && <span className="apply-block">{blockReason}</span>}
                      <button
                        type="submit"
                        className="btn btn-primary apply-submit"
                        disabled={busy || !!blockReason}
                      >
                        {busy ? t.sending : role ? t.roleAs[role] : t.apply}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="apply-empty">{t.nothingOpen}</p>
                )}
                <ErrorAlert message={error} onDismiss={() => setError(null)} />
                {sent && (
                  <p className="apply-sent" role="status">
                    <Icon name="check" size={16} />
                    {t.sent}
                  </p>
                )}
              </section>
            )}

            <section className="apply-history" aria-labelledby="apply-history-head">
              <header className="apply-section-head">
                <h2 id="apply-history-head">{t.historyHead}</h2>
                <span className="apply-section-count">{mine.applications.length}</span>
              </header>
              {!canSubmit && <ErrorAlert message={error} onDismiss={() => setError(null)} />}
              {mine.applications.length === 0 ? (
                <p className="apply-empty">{t.historyEmpty}</p>
              ) : (
                <ul className="apply-history-list">
                  {mine.applications.map((app) => (
                    <HistoryRow
                      key={app.id}
                      t={t}
                      lang={lang}
                      app={app}
                      busy={busy}
                      onWithdraw={() => withdraw(app)}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>
        </form>
      )}
    </div>
  );
}

function Notice({
  tone,
  title,
  body,
  action,
}: {
  tone: "danger" | "warning" | "quiet";
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className={`apply-notice is-${tone}`} role={tone === "quiet" ? undefined : "alert"}>
      <div className="apply-notice-text">
        <strong>{title}</strong>
        <span>{body}</span>
      </div>
      {action}
    </div>
  );
}

/**
 * The roles as a ruled radio sheet: each role's name and job, a mark per standing for who may hold
 * it, and where the visitor is with it. Their own standing's column is lit in frost.
 */
function RoleSheet({
  t,
  mine,
  role,
  disabled,
  onPick,
}: {
  t: Copy;
  mine: MyApplications;
  role: Role | null;
  disabled: boolean;
  onPick: (role: Role) => void;
}) {
  return (
    <div className="role-sheet" role="radiogroup" aria-labelledby="apply-sheet-head">
      <div className="role-sheet-head" aria-hidden="true">
        <span className="role-sheet-title" id="apply-sheet-head">
          {t.sheetHead}
        </span>
        {STANDINGS.map((s) => (
          <span key={s} className={`role-sheet-col ${s === mine.standing ? "is-yours" : ""}`}>
            {t.standings[s]}
            {s === mine.standing && <span className="role-sheet-you">{t.you}</span>}
          </span>
        ))}
        <span className="role-sheet-col is-state" />
      </div>
      <p className="role-sheet-standing">{t.standingLine(mine.standing, mine.team_name)}</p>
      {mine.roles.map((option) => (
        <RoleRow
          key={option.role}
          t={t}
          option={option}
          standing={mine.standing}
          checked={role === option.role}
          disabled={disabled}
          onPick={() => onPick(option.role)}
        />
      ))}
    </div>
  );
}

function RoleRow({
  t,
  option,
  standing,
  checked,
  disabled,
  onPick,
}: {
  t: Copy;
  option: RoleOption;
  standing: PlayerStanding;
  checked: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const open = option.state === "open";
  const allowed = ALLOWED[option.role];
  const name = t.roleNames[option.role] ?? option.role;
  const descId = useId();
  const chip =
    option.state === "held" ? (
      <StatusChip state="done">{t.states.held}</StatusChip>
    ) : option.state === "pending" ? (
      <StatusChip state="waiting">{t.states.pending}</StatusChip>
    ) : option.state === "blocked" && option.blocked ? (
      <StatusChip state="none">{t.states[option.blocked]}</StatusChip>
    ) : null;

  return (
    <label
      className={["role-row", `is-${option.state}`, checked && "is-checked"]
        .filter(Boolean)
        .join(" ")}
    >
      <input
        type="radio"
        name="role"
        className="role-row-input"
        value={option.role}
        checked={checked}
        disabled={!open || disabled}
        aria-describedby={descId}
        onChange={onPick}
      />
      <span className="role-row-mark" aria-hidden="true" />
      <span className="role-row-text">
        <span className="role-row-name">{name}</span>
        <span className="role-row-desc" id={descId}>
          {t.roleDescriptions[option.role]}
        </span>
      </span>
      {STANDINGS.map((s) => {
        const can = allowed?.[s] ?? false;
        return (
          <span
            key={s}
            className={`role-row-cell ${s === standing ? "is-yours" : ""} ${can ? "is-can" : ""}`}
            title={`${t.standings[s]}: ${can ? t.allowed : t.notAllowed}`}
          >
            <Icon name={can ? "check" : "minus"} size={16} />
            <span className="sr-only">
              {t.standings[s]}: {can ? t.allowed : t.notAllowed}
            </span>
          </span>
        );
      })}
      <span className="role-row-state">{chip}</span>
    </label>
  );
}

function HistoryRow({
  t,
  lang,
  app,
  busy,
  onWithdraw,
}: {
  t: Copy;
  lang: Lang;
  app: OwnApplication;
  busy: boolean;
  onWithdraw: () => void;
}) {
  const when = t.appliedOn(formatWhen(app.created_at, lang));
  return (
    <li className={`apply-history-row is-${app.status}`}>
      <div className="apply-history-main">
        <span className="apply-history-role">{t.roleNames[app.role] ?? app.role}</span>
        <StatusChip state={STATUS_CHIP[app.status]}>{t.status[app.status]}</StatusChip>
        {app.status === "pending" && (
          <button
            type="button"
            className="btn btn-secondary btn-sm apply-withdraw"
            disabled={busy}
            onClick={onWithdraw}
          >
            <Icon name="undo" size={14} />
            {t.withdraw}
          </button>
        )}
      </div>
      <p className="apply-history-when">
        {app.decided_at ? `${when} · ${t.decidedOn(formatWhen(app.decided_at, lang))}` : when}
      </p>
      <p className="apply-history-message">{app.message}</p>
    </li>
  );
}
