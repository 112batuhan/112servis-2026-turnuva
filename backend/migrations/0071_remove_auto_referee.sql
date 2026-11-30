-- The auto referee is gone (0067-0069): the referees run every room again, from their
-- own Bancho connection, and the site's bots only follow the rooms (bancho/).

DROP TABLE match_autoref;
DROP TABLE autoref_logs;
DROP TYPE autoref_log_level;
DROP TABLE match_missed_turns;
DROP TYPE draft_step_kind;

ALTER TABLE match_room_settings DROP COLUMN auto_ref;
-- The bots no longer move or kick anyone as they join: the referees do.
ALTER TABLE match_room_settings DROP COLUMN auto_place, DROP COLUMN auto_kick;
ALTER TABLE match_discord DROP COLUMN autoref_reminded_for;
ALTER TABLE app_settings DROP COLUMN auto_rooms;

-- Its notifications. Postgres can't drop enum values, so the kinds stay in
-- notification_kind unused; the site no longer reads them.
DELETE FROM notifications
WHERE kind::text IN ('player_report', 'emergency_stop', 'autoref_stopped',
                     'no_show_forfeit', 'lobby_no_show');
ALTER TABLE notifications DROP COLUMN message;

-- Its Discord jobs still waiting to go out.
DELETE FROM discord_outbox
WHERE job->>'type' IN ('autoref_reminder', 'autoref_alert', 'no_show');
