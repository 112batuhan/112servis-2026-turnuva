-- A player's tournament badges on osu!, which weight their rank in the team value
-- (team_rank.rs). Only a single profile from osu! carries badges, so this is read when they
-- sign in and by the hosts' badge check (rank_refresh.rs); the bulk rank refresh leaves it
-- alone. badges_updated_at is when it was last read.
ALTER TABLE osu_users
    ADD COLUMN badge_count integer NOT NULL DEFAULT 0 CHECK (badge_count >= 0),
    ADD COLUMN badges_updated_at timestamptz;
