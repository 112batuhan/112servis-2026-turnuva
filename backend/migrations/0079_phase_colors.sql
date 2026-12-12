-- Each phase's colour on the tournament's calendar ("#rrggbb"), set by the hosts beside its
-- days. Null: the calendar's default for its place (the `--phase-N` ramp in the frontend's
-- tokens.css: registration first, screening second, then the stages in play order).
ALTER TABLE stages
    ADD COLUMN calendar_color TEXT
        CONSTRAINT stages_calendar_color_hex CHECK (calendar_color ~ '^#[0-9a-f]{6}$');

ALTER TABLE app_settings
    ADD COLUMN registration_color TEXT
        CONSTRAINT registration_color_hex CHECK (registration_color ~ '^#[0-9a-f]{6}$'),
    ADD COLUMN screening_color TEXT
        CONSTRAINT screening_color_hex CHECK (screening_color ~ '^#[0-9a-f]{6}$');
