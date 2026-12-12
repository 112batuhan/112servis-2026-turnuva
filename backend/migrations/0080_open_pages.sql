-- The public pages the hosts have opened. Until a page is opened, its link in the site's top
-- bar is greyed out and can't be clicked (the page itself still answers at its address):
-- the hosts open each one as the tournament gets there. All start locked.
CREATE TYPE public_page AS ENUM ('mappool', 'qualifiers', 'bracket', 'stats', 'pickem');

ALTER TABLE app_settings ADD COLUMN open_pages public_page[] NOT NULL DEFAULT '{}';
