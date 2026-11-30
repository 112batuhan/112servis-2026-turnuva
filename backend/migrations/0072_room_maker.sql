-- The osu! account that made each room (as its referee's connection logged in), a
-- referee of the room by default without BanchoBot ever saying so: the referee page lists
-- it among the room's referees, and a bot's account that made a room counts it against
-- that bot's room limit. Null for a room made elsewhere and added by link, or made
-- before the referees made the rooms.
ALTER TABLE match_rooms ADD COLUMN maker TEXT;
