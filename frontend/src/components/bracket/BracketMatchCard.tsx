import type { BracketMatch, Team } from "../../api/types";
import {
  isLive,
  isUndecided,
  matchCode,
  scoreHalves,
  sourceLabel,
  UNDECIDED_TIME,
  winningSlot,
  type Source,
} from "../../lib/bracket";
import { stageLabel } from "../../lib/bestOf";
import { Icon } from "../Icon";
import { MatchTime } from "./MatchTime";
import "./BracketMatchCard.css";

interface Props {
  match: BracketMatch;
  teams: Map<string, Team>;
  /** What feeds each slot, shown while the slot is empty. */
  sources: [Source | null, Source | null];
  myTeamId?: string | null;
  /** Shows the time left until the match instead of its date. */
  countdown?: boolean;
}

/**
 * A match as the board shows it (Maçlar2.svg), in its grid cell: the navy capsule with the two
 * sides stacked round the vs glyph, the code and round pills on its start, each score a pill on its
 * end, the live pill on its top edge while it's played and the time on its bottom edge.
 */
export function BracketMatchCard({ match, teams, sources, myTeamId, countdown }: Props) {
  const winner = winningSlot(match);
  const live = isLive(match);
  const halves = scoreHalves(match);
  const slots = [
    { id: match.team1_id, score: halves?.[0], source: sources[0] },
    { id: match.team2_id, score: halves?.[1], source: sources[1] },
  ];

  return (
    <div className={live ? "bm-card is-live" : "bm-card"}>
      <div className="bm-card-body">
        {slots.map((slot, i) => {
          const team = slot.id ? teams.get(slot.id) : undefined;
          const classes = [
            "bm-card-team",
            `is-side-${i + 1}`,
            winner === i + 1 && "is-winner",
            winner !== null && winner !== i + 1 && "is-loser",
            myTeamId && slot.id === myTeamId && "is-mine",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div key={i} className={classes}>
              <span className={team ? "bm-card-name" : "bm-card-name is-empty"}>
                {team ? team.name : slot.source ? sourceLabel(slot.source) : "Belirlenmedi"}
              </span>
              <span className="bm-card-score">{slot.score ?? ""}</span>
            </div>
          );
        })}
        <Icon name="vs" size={11} className="bm-card-vs" />
      </div>

      <div className="bm-card-tags">
        <span className={`bm-card-tag bm-card-code is-${match.side}`}>{matchCode(match)}</span>
        {match.stage && (
          // The round, short; hovered, in full ("Quarterfinals · Bo9").
          <abbr className="bm-card-tag bm-card-round" title={stageLabel(match.stage)}>
            {match.stage.abbreviation ?? match.stage.name}
          </abbr>
        )}
      </div>

      {live && (
        <span className="bm-card-tag bm-card-live">
          <span className="bm-card-live-dot" aria-hidden="true" />
          Canlı
        </span>
      )}

      <div className="bm-card-foot">
        {isUndecided(match) ? (
          // Its time is whichever its potential matches' teams agree on; the list and the calendar show them.
          <span
            className="bm-card-tag bm-card-when is-undecided"
            title={`${match.potentials.length} olası eşleşme`}
          >
            {UNDECIDED_TIME}
          </span>
        ) : (
          match.starts_at && (
            <span className="bm-card-tag bm-card-when">
              <MatchTime startsAt={match.starts_at} countdown={countdown} />
            </span>
          )
        )}
      </div>
    </div>
  );
}
