-- Applications to join the staff in one role (`/apply`), which the hosts accept (giving the
-- role) or reject on `/admin/applications`. Only the roles in application.rs's APPLICABLE
-- are open to them. A user has at most one pending application per role; a decided one
-- stays as the record, and they can apply again.
CREATE TYPE application_status AS ENUM ('pending', 'accepted', 'rejected');

CREATE TABLE staff_applications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES osu_users(id) ON DELETE CASCADE,
    role        staff_role NOT NULL
        CHECK (role IN ('referee', 'streamer', 'pool_tester', 'custom_mapper', 'commentator')),
    -- What the applicant wrote to the hosts.
    message     TEXT NOT NULL,
    status      application_status NOT NULL DEFAULT 'pending',
    decided_by  UUID REFERENCES osu_users(id) ON DELETE SET NULL,
    decided_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((status = 'pending') = (decided_at IS NULL))
);

CREATE UNIQUE INDEX staff_applications_pending_key
    ON staff_applications (user_id, role) WHERE status = 'pending';
CREATE INDEX staff_applications_user_idx ON staff_applications (user_id);

-- The application a staff_application, application_accepted or application_rejected
-- notification is about. Withdrawing a pending application deletes it, and with it the
-- hosts' notices of it.
ALTER TABLE notifications
    ADD COLUMN application_id UUID REFERENCES staff_applications(id) ON DELETE CASCADE;

ALTER TABLE notifications
    DROP CONSTRAINT notifications_subject_check,
    ADD CONSTRAINT notifications_subject_check
        CHECK (match_id IS NOT NULL OR team_id IS NOT NULL OR application_id IS NOT NULL
               OR kind IN ('banned', 'player_banned'));

-- Whether a team is out of the tournament: the bracket was made without it (cut at the
-- seeding), or it lost a concluded bracket match whose loser goes nowhere (a losers-side
-- match, or the grand final's last). A match decided by forfeit is lost by the slot that
-- forfeited.
CREATE FUNCTION team_eliminated(team UUID) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT (
        EXISTS (SELECT 1 FROM bracket_matches
                WHERE team1_id IS NOT NULL OR team2_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM bracket_matches WHERE team IN (team1_id, team2_id))
    ) OR EXISTS (
        SELECT 1
        FROM bracket_matches b
        JOIN matches m ON m.id = b.match_id
        WHERE m.concluded_at IS NOT NULL
          AND team IN (b.team1_id, b.team2_id)
          AND NOT EXISTS (SELECT 1 FROM bracket_links l
                          WHERE l.source_id = b.match_id AND l.outcome = 'loser')
          AND CASE WHEN b.forfeit_slot IS NOT NULL THEN b.forfeit_slot
                   WHEN b.team1_score < b.team2_score THEN 1
                   WHEN b.team2_score < b.team1_score THEN 2
              END = CASE WHEN b.team1_id = team THEN 1 ELSE 2 END
    )
$$;
