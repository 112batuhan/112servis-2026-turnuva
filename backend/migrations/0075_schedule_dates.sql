-- The tournament's calendar, for the landing page's calendar and the top bar's phase
-- strip: the days each stage is played, and the two phases before the first stage
-- (registration and screening), which aren't stages. Every date is optional; a phase
-- without its days stays off the calendar.
ALTER TABLE stages
    ADD COLUMN starts_on DATE,
    ADD COLUMN ends_on DATE,
    ADD CONSTRAINT stages_dates_in_order CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on);

ALTER TABLE app_settings
    ADD COLUMN registration_starts_on DATE,
    ADD COLUMN registration_ends_on DATE,
    ADD COLUMN screening_starts_on DATE,
    ADD COLUMN screening_ends_on DATE,
    ADD CONSTRAINT registration_dates_in_order
        CHECK (registration_starts_on IS NULL OR registration_ends_on IS NULL
               OR registration_ends_on >= registration_starts_on),
    ADD CONSTRAINT screening_dates_in_order
        CHECK (screening_starts_on IS NULL OR screening_ends_on IS NULL
               OR screening_ends_on >= screening_starts_on);
