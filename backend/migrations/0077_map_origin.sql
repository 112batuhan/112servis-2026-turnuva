-- A pool map's tag, now one of three: custom (mapped for the tournament), original (an
-- original song, made for the tournament) or neither (NULL: a map from the osu! catalogue as
-- it is). Replaces 0076's is_custom, whose false meant "from the catalogue": those maps carry
-- no tag now, and the custom ones stay custom.
CREATE TYPE map_origin AS ENUM ('custom', 'original');
ALTER TABLE pool_maps ADD COLUMN origin map_origin;
UPDATE pool_maps SET origin = 'custom' WHERE is_custom;
ALTER TABLE pool_maps DROP COLUMN is_custom;
