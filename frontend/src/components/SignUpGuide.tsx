import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { linkDiscord, loginWithOsu } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { canPlay } from "../auth/roles";
import { initialLang, saveLang, type Lang } from "../lib/applyLang";
import { readSession, removeSession, writeSession } from "../lib/storage";
import { DiscordMark } from "./DiscordMark";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { SectionHead } from "./SectionHead";
import "./SignUpGuide.css";

/** Who is signing up: a player (to a team) or a staff applicant (to /apply). */
export type GuideKind = "player" | "staff";

// Both OAuth callbacks land back on `/`, so the guide a visitor left through osu! or Discord is
// kept for the tab and the landing page opens it again at the step they've reached.
const GUIDE_KEY = "signup-guide";

/** The guide this tab left the site in the middle of, if any. */
export function pendingGuide(): GuideKind | null {
  const saved = readSession(GUIDE_KEY);
  return saved === "player" || saved === "staff" ? saved : null;
}

const PLAYER = {
  title: "Kayıt ol",
  close: "Kapat",
  login: "osu! ile giriş yap",
  loginAction: "Giriş yap",
  signedInAs: (name: string) => `${name} olarak giriş yaptın.`,
  discord: "Discord'u bağla",
  discordAction: "Bağla",
  linkedAs: (name: string) => `@${name} bağlı.`,
  discordRelink: "Yeniden bağla",
  finish: "Takımını kur",
  finishAction: "Takımım'a git",
  cannotPlay: "Ekipte rolün olduğu için oynayamazsın.",
  done: "tamamlandı",
  language: "",
};

const STAFF: Record<Lang, typeof PLAYER> = {
  tr: {
    ...PLAYER,
    title: "Staff kayıt",
    finish: "Başvurunu yaz",
    finishAction: "Başvuru sayfası",
    language: "Dil",
  },
  en: {
    title: "Staff sign-up",
    close: "Close",
    login: "Sign in with osu!",
    loginAction: "Sign in",
    signedInAs: (name: string) => `Signed in as ${name}.`,
    discord: "Link Discord",
    discordAction: "Link",
    linkedAs: (name: string) => `@${name} linked.`,
    discordRelink: "Link again",
    finish: "Write your application",
    finishAction: "Application page",
    cannotPlay: "",
    done: "done",
    language: "Language",
  },
};

interface Props {
  kind: GuideKind;
  onClose: () => void;
}

/**
 * Signing up, step by step, over the landing page: sign in with osu!, link Discord, then on to
 * Takımım (a player) or the application page (staff, in Turkish or English). Each step that leaves
 * the site remembers the guide, so it opens again at the next step when the visitor is back.
 */
export function SignUpGuide({ kind, onClose }: Props) {
  const { user } = useAuth();
  const [lang, setLang] = useState<Lang>(() => (kind === "staff" ? initialLang() : "tr"));
  const t = kind === "staff" ? STAFF[lang] : PLAYER;
  const ref = useRef<HTMLDialogElement>(null);

  // A modal dialog: the page behind is inert, Escape closes it, focus starts on the step to take.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // No close() on cleanup: its close event would come after a Strict Mode remount and shut the
    // guide; unmounting takes the dialog, and its modality, away anyway.
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-next]")?.focus();
  }, []);

  const close = () => {
    removeSession(GUIDE_KEY);
    onClose();
  };
  const leaveFor = (go: () => void) => () => {
    writeSession(GUIDE_KEY, kind);
    go();
  };

  const discord = user?.discord ?? null;
  const linked = !!discord && discord.in_guild !== false;
  const current = !user ? 0 : !linked ? 1 : 2;

  // A finished step says what was done: who signed in, which Discord account is linked.
  const steps: { title: string; doneNote?: string; action: ReactNode }[] = [
    {
      title: t.login,
      doneNote: user ? t.signedInAs(user.username) : undefined,
      action: (
        <button
          type="button"
          className="pill pill-osu pill-lg signup-guide-action"
          onClick={leaveFor(loginWithOsu)}
          data-next
        >
          <Icon name="osu" size={18} />
          {t.loginAction}
        </button>
      ),
    },
    {
      title: t.discord,
      doneNote: discord ? t.linkedAs(discord.username) : undefined,
      // Linked but out of the server: linking again puts them back in.
      action: (
        <button
          type="button"
          className="pill pill-lg signup-guide-action signup-guide-discord"
          onClick={leaveFor(linkDiscord)}
          data-next
        >
          <DiscordMark size={18} />
          {discord ? t.discordRelink : t.discordAction}
        </button>
      ),
    },
    {
      title: t.finish,
      action:
        kind === "player" && user && !canPlay(user) ? (
          <p className="signup-step-warning">{t.cannotPlay}</p>
        ) : (
          <Link
            to={kind === "player" ? "/team" : "/apply"}
            className="pill pill-primary pill-lg signup-guide-action"
            onClick={() => removeSession(GUIDE_KEY)}
            data-next
          >
            {t.finishAction}
            <Icon name="arrowRight" size={18} />
          </Link>
        ),
    },
  ];

  function switchLang(next: Lang) {
    setLang(next);
    saveLang(next);
  }

  return (
    <dialog
      ref={ref}
      className="signup-guide"
      lang={lang}
      aria-labelledby="signup-guide-title"
      onClose={close}
      // A click on the backdrop lands on the dialog itself; the panel covers the rest of it.
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="signup-guide-panel">
        <SectionHead id="signup-guide-title" title={t.title} className="signup-guide-head" />
        <IconButton
          icon="close"
          label={t.close}
          variant="round"
          iconSize={18}
          className="signup-guide-close"
          onClick={close}
        />

        {kind === "staff" && (
          <div className="signup-guide-lang" role="group" aria-label={t.language}>
            {(["tr", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                className={`pill pill-sm ${lang === l ? "pill-glass" : "pill-navy"}`}
                aria-pressed={lang === l}
                lang={l}
                onClick={() => switchLang(l)}
              >
                {l === "tr" ? "Türkçe" : "English"}
              </button>
            ))}
          </div>
        )}

        <ol className="signup-steps">
          {steps.map((step, i) => {
            const state = i < current ? "done" : i === current ? "current" : "pending";
            return (
              <li
                key={i}
                className={`signup-step is-${state}`}
                aria-current={state === "current" ? "step" : undefined}
              >
                <span
                  className={`pill signup-step-mark ${state === "done" ? "pill-frost" : state === "current" ? "pill-current" : ""}`}
                  aria-hidden="true"
                >
                  {state === "done" ? <Icon name="checkBold" size={16} /> : i + 1}
                </span>
                <h3 className="signup-step-title">
                  {step.title}
                  {state === "done" && <span className="sr-only"> ({t.done})</span>}
                </h3>
                {state === "done" && step.doneNote && (
                  <p className="signup-step-done">{step.doneNote}</p>
                )}
                {state === "current" && step.action}
              </li>
            );
          })}
        </ol>
      </div>
    </dialog>
  );
}
