import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { loginWithOsu } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { canAccess, canPlay, isStaff } from "../auth/roles";
import type { PublicPage } from "../api/types";
import { ADMIN_TABS, isAdminPath } from "../lib/adminTabs";
import { isLocked, useOpenPages } from "../lib/useOpenPages";
import { useTournament } from "../lib/useTournament";
import halo from "../assets/backdrop/halo.webp";
import { Icon } from "./Icon";
import { MatchTicker } from "./topbar/MatchTicker";
import { PhaseStrip } from "./topbar/PhaseStrip";
import { NotificationBell } from "./NotificationBell";
import "./NavBar.css";

// Where "Siteye dön" leads from /admin: the last public page, or home after opening /admin directly.
let lastPublicPath = "/";

/** The top bar: the public one on the site, the admin tabs on /admin. */
export function NavBar() {
  const { pathname, search, hash } = useLocation();
  const inAdmin = isAdminPath(pathname);
  useEffect(() => {
    if (!inAdmin) lastPublicPath = pathname + search + hash;
  }, [inAdmin, pathname, search, hash]);
  return inAdmin ? <AdminNavBar /> : <PublicBar />;
}

const pillLink = ({ isActive }: { isActive: boolean }) =>
  isActive ? "topbar-link is-active" : "topbar-link";

const LOCKED_HINT = "Turnuva ilerledikçe bu sayfa açılacak";

/**
 * A top bar link to a page the hosts open when the tournament gets there (/admin/stages): until
 * then its name is greyed out and leads nowhere. The page itself still answers at its address.
 */
function PageLink({
  page,
  to,
  open,
  children,
}: {
  page: PublicPage;
  to: string;
  open: ReadonlySet<PublicPage> | null;
  children: string;
}) {
  if (!isLocked(open, page)) {
    return (
      <NavLink to={to} className={pillLink}>
        {children}
      </NavLink>
    );
  }
  // Still in the tab order, so the reason can be reached without a mouse.
  return (
    <span
      className="topbar-link is-locked"
      role="link"
      aria-disabled="true"
      tabIndex={0}
      title={LOCKED_HINT}
    >
      {children}
    </span>
  );
}

/**
 * The public pages' top bar, as the designs draw it: the links split around the trophy; under the
 * left half's the tournament's phases, under the right half's the match on now (or next) and the
 * player's way to their team; the account at the right end.
 * It scrolls away with the page: sticky table heads stick to the top of the window.
 */
function PublicBar() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { phases, bracket } = useTournament();
  const open = useOpenPages();

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--nav-height", "0px");
    return () => {
      root.style.removeProperty("--nav-height");
    };
  }, []);

  async function handleSignOut() {
    await signOut();
    navigate("/");
  }

  return (
    <header className="topbar">
      <div className="topbar-half is-left">
        <nav className="topbar-links" aria-label="Ana menü">
          <NavLink to="/" end className={pillLink}>
            Ana Sayfa
          </NavLink>
          <NavLink to="/rules" className={pillLink}>
            Kurallar
          </NavLink>
          <NavLink to="/teams" className={pillLink}>
            Takımlar
          </NavLink>
          <PageLink page="mappool" to="/mappool" open={open}>
            Mappool
          </PageLink>
          <PageLink page="qualifiers" to="/qualifiers" open={open}>
            Qualifier
          </PageLink>
          <PageLink page="bracket" to="/bracket" open={open}>
            Maçlar
          </PageLink>
        </nav>
        <PhaseStrip phases={phases} />
      </div>

      <Link to="/" className="topbar-trophy" aria-label="112servis 2026, ana sayfa">
        <img className="topbar-halo" src={halo} alt="" />
        <Icon name="trophy" size={84} className="topbar-trophy-mark" />
      </Link>

      <div className="topbar-half is-right">
        <div className="topbar-row">
          <nav className="topbar-links" aria-label="Turnuva">
            <PageLink page="stats" to="/stats" open={open}>
              İstatistik
            </PageLink>
            <PageLink page="pickem" to="/pickem" open={open}>
              Pick'em
            </PageLink>
            <NavLink to="/staff" className={pillLink}>
              Ekip
            </NavLink>
            {/* Only while the rules leave them a staff role to apply for (backend application.rs). */}
            {user?.can_apply && (
              <NavLink to="/apply" className={pillLink}>
                Ekibe katıl
              </NavLink>
            )}
          </nav>
          <div className="topbar-account">
            {isStaff(user) && (
              <Link to="/admin" className="topbar-admin" title="Yönetim">
                <Icon name="settings" size={16} />
                <span className="topbar-admin-text">Yönetim</span>
              </Link>
            )}
            {user && <NotificationBell key={user.id} />}
            {user ? (
              <>
                <NavLink
                  to="/profile"
                  className="topbar-user"
                  aria-label={`Profil: ${user.username}`}
                >
                  <span className="topbar-avatar">
                    {user.avatar_url && <img src={user.avatar_url} alt="" />}
                  </span>
                  <span className="topbar-username">{user.username}</span>
                </NavLink>
                <button
                  type="button"
                  className="topbar-signout"
                  title="Çıkış yap"
                  aria-label="Çıkış yap"
                  onClick={handleSignOut}
                >
                  <Icon name="exit" size={26} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="pill pill-osu pill-lg topbar-login"
                onClick={loginWithOsu}
              >
                osu! ile giriş yap
              </button>
            )}
          </div>
        </div>
        <div className="topbar-sub">
          <MatchTicker bracket={bracket} />
          {user && !user.discord && (
            <Link to="/discord" className="pill pill-sm topbar-discord">
              <Icon name="discord" size={13} />
              Discord bağla
            </Link>
          )}
          {canPlay(user) && (
            <NavLink to="/team" className="pill pill-primary topbar-team">
              Takımım
            </NavLink>
          )}
        </div>
      </div>
    </header>
  );
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? "nav-link is-active" : "nav-link";

/**
 * The admin pages' top bar: the admin tabs on a tinted background, a label in the middle, and a
 * button back to the public page the user came from.
 */
function AdminNavBar() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // The bar's height as --nav-height on the root, for anything that sticks under it (it wraps to
  // two rows on a phone).
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty("--nav-height", `${bar.offsetHeight}px`),
    );
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--nav-height");
    };
  }, []);

  // The tabs never wrap: when they don't fit they scroll sideways in one row, so the bar stays
  // one line tall. Keep the current page's tab in view.
  const linksRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const links = linksRef.current;
    const active = links?.querySelector<HTMLElement>(".nav-link.is-active");
    if (!links || !active || links.scrollWidth <= links.clientWidth) return;
    links.scrollLeft = active.offsetLeft - (links.clientWidth - active.offsetWidth) / 2;
  }, [pathname]);

  // Which ends of the row have tabs scrolled out of view, so those edges fade out.
  const [overflow, setOverflow] = useState({ start: false, end: false });
  useEffect(() => {
    const links = linksRef.current;
    if (!links) return;
    const update = () => {
      const max = links.scrollWidth - links.clientWidth;
      const start = links.scrollLeft > 1;
      const end = links.scrollLeft < max - 1;
      setOverflow((o) => (o.start === start && o.end === end ? o : { start, end }));
    };
    update();
    links.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(links);
    return () => {
      links.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [user]);
  const fade =
    [overflow.start && "start", overflow.end && "end"].filter(Boolean).join(" ") || undefined;

  async function handleSignOut() {
    await signOut();
    navigate("/");
  }

  return (
    <header ref={barRef} className="navbar is-admin">
      <div className="nav-main">
        <NavLink to="/" className="nav-brand" aria-label="112servis 2026, ana sayfa">
          <Icon name="trophy" size={26} className="nav-brand-mark" />
          <span className="nav-brand-text">
            112servis <span className="nav-brand-year">2026</span>
          </span>
        </NavLink>

        <nav ref={linksRef} className="nav-links" data-fade={fade} aria-label="Yönetim bölümleri">
          {ADMIN_TABS.filter((tab) => canAccess(user, tab.access)).map((tab) => (
            <NavLink key={tab.path} to={tab.path} className={linkClass}>
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="nav-mode">
        <span className="nav-mode-label">
          <Icon name="settings" size={14} />
          Yönetim panelindesin
        </span>
      </div>

      <div className="nav-account">
        <Link to={lastPublicPath} className="btn btn-secondary btn-sm">
          <Icon name="arrowLeft" size={14} />
          Siteye dön
        </Link>
        {user && <NotificationBell key={user.id} />}
        {user && (
          <>
            <NavLink to="/profile" className="nav-user" aria-label={`Profil: ${user.username}`}>
              {user.avatar_url && <img className="nav-avatar" src={user.avatar_url} alt="" />}
              <span className="nav-username">{user.username}</span>
            </NavLink>
            <button
              type="button"
              className="btn btn-secondary btn-sm nav-signout"
              title="Çıkış yap"
              onClick={handleSignOut}
            >
              <Icon name="logOut" size={14} />
              <span className="nav-signout-text">Çıkış yap</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
