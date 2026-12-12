import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { errorMessage } from "../../api/client";
import { fetchPublicBracket } from "../../api/bracket";
import type { BracketMatch, PublicBracket, Team } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { BracketCalendar } from "../../components/bracket/BracketCalendar";
import { BracketGrid } from "../../components/bracket/BracketGrid";
import { BracketSearch, useBracketSearch } from "../../components/bracket/BracketSearch";
import {
  SelectedMatchBar,
  SubscribeButton,
  useSubscriptions,
} from "../../components/bracket/MatchSubscription";
import {
  BracketViewCycler,
  CountdownToggle,
  useBracketView,
  useCountdownMode,
  useLinkedMatch,
} from "../../components/bracket/BracketViewTabs";
import { ErrorAlert } from "../../components/ErrorAlert";
import { LocalTimeNote } from "../../components/LocalTimeNote";
import { FixtureRow } from "../../components/FixtureRow";
import { SectionHead } from "../../components/SectionHead";
import {
  fixturePath,
  groupByStage,
  hasMatchPage,
  incomingSources,
  matchPagePath,
  withPotentials,
  withScore,
  type StageGroup,
} from "../../lib/bracket";
import { useLiveRefresh } from "../../lib/useLiveRefresh";
import { useLiveBracket } from "../../live/LiveContext";
import { usePageTitle } from "../../lib/usePageTitle";
import "./BracketPage.css";

export function BracketPage() {
  usePageTitle("Maçlar");
  const { user } = useAuth();
  const [data, setData] = useState<PublicBracket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useBracketView("public");
  const [countdown, toggleCountdown] = useCountdownMode("public");
  // Selecting a match only highlights it and the lines into and out of it.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The match a view opens on, centred or scrolled to (a new object each time): switching views passes the
  // selected one, so the match last clicked in one view is where the next one starts.
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const openView = (next: typeof view, id: string | null) => {
    if (id) setSelectedId(id);
    setFocus(id ? { id } : null);
    setView(next);
  };
  const pickView = (next: typeof view) => openView(next, selectedId);
  // A team's match history links to a match on the grid.
  useLinkedMatch((id) => openView("grid", id));

  const reload = useCallback(async () => setData(await fetchPublicBracket()), []);

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [reload]);

  const teams = useMemo(() => new Map<string, Team>(data?.teams.map((t) => [t.id, t])), [data]);
  const matches = useMemo(() => data?.matches ?? [], [data]);
  // A failed refresh keeps what's shown; the next one tries again.
  useLiveRefresh(matches, () => reload().catch(() => {}));
  useLiveBracket(
    (e) =>
      setData(
        (d) =>
          d && { ...d, matches: withScore(d.matches, e.match_id, e.team1_score, e.team2_score) },
      ),
    () => reload().catch(() => {}),
  );
  const search = useBracketSearch(matches, teams);
  // Signed-in users can ask to be pinged on Discord when a match is about to start.
  const subs = useSubscriptions(user != null);
  const selected = matches.find((m) => m.id === selectedId);
  const shared = {
    matches,
    teams,
    myTeamId: data?.my_team_id,
    viewerId: user?.id,
    selectedId,
    hits: search.hits,
  };

  // The stages the matches are played in, in play order, for the pills under the title.
  const stageGroups = useMemo(() => groupByStage(withPotentials(matches)), [matches]);
  const [stageId, setStageId] = useState<string | null>(null);
  // What the board last fitted itself to (a new object each pick, so picking it again refits).
  const [fitStage, setFitStage] = useState<{ ids: ReadonlySet<string> } | null>(null);
  const pickStage = (id: string) => {
    // On the list it shows only that stage; on the board it lights every match of it and fits them
    // all in the view; on the calendar it greys out the other days (and leaves a day without it).
    // Pressed again, it lets go.
    const next = stageId === id ? null : id;
    setStageId(next);
    if (view === "grid" && next)
      setFitStage({ ids: new Set(matches.filter((m) => m.stage?.id === next).map((m) => m.id)) });
  };
  // The matches the board lights for the picked stage.
  const stageMatchIds = useMemo(
    () =>
      stageId ? new Set(matches.filter((m) => m.stage?.id === stageId).map((m) => m.id)) : null,
    [matches, stageId],
  );

  return (
    <div className="page bracket-page">
      <SectionHead
        level="page"
        title="Maçlar"
        lead={
          // The view, then the stages beside it, before the rule (as Mappool, İstatistik and
          // Pick'em set their stage pills).
          data &&
          data.matches.length > 0 && (
            <div className="bracket-page-lead">
              <BracketViewCycler view={view} onChange={pickView} />
              <nav className="stage-pills" aria-label="Stage">
                {stageGroups
                  .filter((g) => g.stage)
                  .map((g) => (
                    <button
                      key={g.stage!.id}
                      type="button"
                      className={
                        stageId === g.stage!.id ? "pill pill-sm pill-current" : "pill pill-sm"
                      }
                      aria-pressed={stageId === g.stage!.id}
                      onClick={() => pickStage(g.stage!.id)}
                    >
                      {g.stage!.name}
                    </button>
                  ))}
              </nav>
            </div>
          )
        }
        below={
          data &&
          data.matches.length > 0 && (
            <>
              <BracketSearch query={search.query} onChange={search.setQuery} hits={search.hits} />
              {view === "grid" && <CountdownToggle on={countdown} onToggle={toggleCountdown} />}
              <LocalTimeNote />
            </>
          )
        }
      />
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      <ErrorAlert message={subs.error} onDismiss={subs.clearError} />
      {!data && !error && <p className="status">Yükleniyor…</p>}
      {data?.matches.length === 0 && <p className="status">Bracket henüz hazırlanmadı.</p>}

      {data && data.matches.length > 0 && (
        <>
          {view !== "list" && <SelectedMatchBar match={selected} teams={teams} subs={subs} />}
          {view === "grid" && (
            <BracketGrid
              {...shared}
              centerOn={focus}
              onSelect={setSelectedId}
              linkOf={(m) => (hasMatchPage(m) ? matchPagePath(m.id) : null)}
              countdown={countdown}
              highlighted={stageMatchIds}
              fitOn={fitStage}
            />
          )}
          {view === "list" && (
            <MatchCapsules
              groups={stageGroups.filter((g) => !stageId || g.stage?.id === stageId)}
              teams={teams}
              myTeamId={data.my_team_id}
              hits={search.hits}
              focusId={focus?.id ?? null}
              renderActions={
                subs.ids ? (m) => <SubscribeButton match={m} subs={subs} /> : undefined
              }
            />
          )}
          {view === "calendar" && (
            <BracketCalendar
              {...shared}
              focusId={focus?.id}
              onSelect={setSelectedId}
              stageId={stageId}
            />
          )}
        </>
      )}
    </div>
  );
}

interface CapsulesProps {
  groups: StageGroup<BracketMatch>[];
  teams: Map<string, Team>;
  myTeamId: string | null | undefined;
  hits: Set<string> | null;
  focusId: string | null;
  renderActions?: (m: BracketMatch) => ReactNode;
}

/** The list view: each stage's matches as match capsules, in time order, under the stage's name. */
function MatchCapsules({ groups, teams, myTeamId, hits, focusId, renderActions }: CapsulesProps) {
  const all = useMemo(() => groups.flatMap((g) => g.matches), [groups]);
  const sources = useMemo(() => incomingSources(all), [all]);
  useEffect(() => {
    if (focusId)
      document
        .getElementById(`match-${focusId}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusId]);
  const shown = groups
    .map((g) => ({ ...g, matches: hits ? g.matches.filter((m) => hits.has(m.id)) : g.matches }))
    .filter((g) => g.matches.length > 0);
  if (shown.length === 0) return <p className="status">Aramaya uyan maç yok.</p>;

  return (
    <div className="match-capsules">
      {shown.map((g) => (
        <section key={g.stage?.id ?? "none"} className="match-capsules-stage">
          <h2 className="match-capsules-title">
            {g.stage ? g.stage.name : "Stage'i belirlenmemiş"}
            {g.stage?.best_of && <span className="match-capsules-bo">Bo{g.stage.best_of}</span>}
          </h2>
          <ul className="fixture-list">
            {g.matches.map((m) => (
              <li key={m.id}>
                <FixtureRow
                  id={`match-${m.id}`}
                  match={m}
                  to={fixturePath(m)}
                  team1={m.team1_id ? teams.get(m.team1_id) : undefined}
                  team2={m.team2_id ? teams.get(m.team2_id) : undefined}
                  sources={sources.get(m.id)}
                  ownTeamId={myTeamId}
                  highlight={m.id === focusId}
                  actions={renderActions?.(m)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
