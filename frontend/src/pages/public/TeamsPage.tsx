import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { errorMessage } from "../../api/client";
import { fetchPublicTeams } from "../../api/teams";
import type { TeamList } from "../../api/types";
import { ErrorAlert } from "../../components/ErrorAlert";
import { RanksUpdated } from "../../components/RanksUpdated";
import { SectionHead } from "../../components/SectionHead";
import { TeamPlate } from "../../components/TeamPlate";
import { TeamRow, TeamRows } from "../../components/TeamRow";
import { TeamViewCycler, useTeamView } from "../../components/TeamViewTabs";
import { teamAnchorId } from "../../lib/teamLink";
import { usePageTitle } from "../../lib/usePageTitle";
import "./TeamsPage.css";

export function TeamsPage() {
  usePageTitle("Takımlar");
  const [list, setList] = useState<TeamList | null>(null);
  const teams = list?.teams;
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useTeamView("public");
  // The qualifier column shows once any team has a place in it.
  const seeded = teams?.some((t) => t.qualifier) ?? false;
  // Set when another page linked to a team (/teams#team-<id>).
  const target = useLocation().hash.slice(1);

  useEffect(() => {
    fetchPublicTeams()
      .then(setList)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (teams && target)
      document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [teams, target]);

  return (
    <div className="page">
      <SectionHead
        level="page"
        className="teams-head"
        title="Kayıtlı Takımlar"
        lead={
          teams && (
            <>
              <span className="section-head-count">{teams.length}</span>
              {list?.frozen && (
                <span className="badge badge-success" title="Takımlar kesinleşti">
                  Kesinleşti
                </span>
              )}
              <TeamViewCycler view={view} onChange={setView} />
            </>
          )
        }
        underRule={list && <RanksUpdated at={list.ranks_updated_at} />}
      />
      <ErrorAlert message={error} onDismiss={() => setError(null)} />
      {!teams && !error && <p className="status">Yükleniyor…</p>}
      {teams?.length === 0 && <p className="status">Henüz takım yok.</p>}
      {teams && teams.length > 0 && view === "cards" && (
        <div className="team-plate-grid">
          {teams.map((team) => (
            <TeamPlate
              key={team.id}
              team={team}
              qualifier={seeded ? team.qualifier : undefined}
              highlight={teamAnchorId(team.id) === target}
              showMatches
            />
          ))}
        </div>
      )}
      {teams && teams.length > 0 && view === "rows" && (
        <TeamRows qualifier={seeded}>
          {teams.map((team) => (
            <TeamRow
              key={team.id}
              team={team}
              qualifier={seeded ? team.qualifier : undefined}
              highlight={teamAnchorId(team.id) === target}
            />
          ))}
        </TeamRows>
      )}
    </div>
  );
}
