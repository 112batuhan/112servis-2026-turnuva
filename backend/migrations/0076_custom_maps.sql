-- Whether a pool map was mapped for the tournament (a custom map) rather than taken from
-- the osu! catalogue as it is (an original). Map poolers mark it in the editor; the public
-- pool and the statistics show it as the map's CUSTOM / ORIGINAL tag.
ALTER TABLE pool_maps ADD COLUMN is_custom BOOLEAN NOT NULL DEFAULT false;
