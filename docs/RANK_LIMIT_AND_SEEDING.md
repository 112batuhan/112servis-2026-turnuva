# Rank limit and seeding


---

## The rank limit

Teams are two players. The limit doesn't cap each player's rank on its own. Each player's osu!standard **global rank**, weighted by their **tournament badges**, is turned into a **player value**, and the two players' values together, the **team value**, must not be above the limit:

```
badge-weighted rank   R_bws = rank ^ (0.9937^(badges²))
fitted pp             P_bws = 27035 − 1892 · ln(R_bws)
player value          P     = P_bws − (1 − S) · W · ln(1 + exp((P_bws − T) / W))
team value            = player value (A) + player value (B)

T = 13700, W = 1290, S = 0.12
limit = 20500        (a team may register while team value ≤ 20500)
```

### Where the formula comes from

It follows the Desmos sheet [2026 Son Kis rank hesaplamasi](https://www.desmos.com/calculator/lwq3p1vq22), in three steps:

1. **BWS.** The rank is lowered for every tournament badge the player has, with the badge-weighted seeding formula osu! tournaments usually use, so a player with badges counts as stronger than their rank alone says (#61 with 9 badges counts as #12). The sheet writes it as `R_real · 0.9937^(B²)`; the standard formula, used here, raises the rank to that power instead.
2. **Rank to pp.** The badge-weighted rank becomes a pp-like number through a curve fitted to the global ranks and pp of Turkish players ([the fitted player curve](https://docs.google.com/spreadsheets/d/1yh7BeUyXR9o5S24P6TZvjDfKyDQSm4DFlNbT3f8wJis/edit?gid=519628769#gid=519628769)). The sheet writes this pair as `R = 27035 · exp((27035 − P) / 1892)` and `P = 27035 + 1892 · ln(27035 / R)`. The two cancel out on the sheet's graph, whose axis is pp, but started from a real rank they give about 28 900 at #10 000, and every team would be over the limit. A least-squares fit of pp against ln(rank) over the spreadsheet's 1000 players gives exactly `P = 27035 − 1892 · ln(R)` (#14 259: 8 939 pp real, 8 938 fitted), and that is what the site uses.
3. **Flattening the top.** Below about `T` the value is the fitted pp; above it, the value rises only `S` (12%) as fast as the pp does, bending over a width of about `W`. This lets the top players team up with fair partners instead of only very low ranked ones.

`T`, `W`, `S` and the limit were set by discussion, minding the possible teams of the top players.

**Badges.** Only tournament badges count. osu! says nothing about a badge but its description, so the site counts every badge except those whose description names something other than a tournament: staff teams (nomination, assessment, moderation, support, alumni), contributions, translations and the wiki, beatmap spotlights, mapping, storyboard, fanart, skinning and other contests, featured artists, Community Choice, Aspire and playtesting (`NOT_TOURNAMENT` in `backend/src/osu_api/user.rs`). Hosts can check a player's count on their osu! profile.

The calculation is in `backend/src/team_rank.rs`.

### What it means in practice

For a player without badges:

| Player's rank | Player value | Best rank their teammate may have (no badges) |
|---|---|---|
| #1 | 15 300 | #102 741 |
| #100 | 14 224 | #58 095 |
| #1 000 | 13 056 | #31 253 |
| #5 000 | 10 796 | #9 252 |
| #6 830 | 10 250 | #6 830 (two equal players at the limit) |
| #10 000 | 9 562 | #4 603 |
| #50 000 | 6 559 | #245 |
| #102 741 and beyond | ≤ 5 200 | anyone, #1 included |

And for a #5 000 player with badges:

| Badges | Badge-weighted rank | Player value | Best rank their teammate may have (no badges) |
|---|---|---|---|
| 0 | #5 000 | 10 796 | #9 252 |
| 1 | #4 739 | 10 888 | #9 731 |
| 3 | #3 122 | 11 575 | #14 145 |
| 5 | #1 440 | 12 660 | #25 312 |
| 10 | #92 | 14 245 | #58 747 |

- **No rank is excluded.** Every player has possible partners: from about #103 000 on, a player can team up with anyone, #1 included.
- The curve flattens towards the top, so the difference between #1 and #100 is small (1 076), and the difference between #1 000 and #5 000 is large (2 260).
- One badge changes little (the weight grows with the square of the count); several count like a much better rank.

### How it is applied

- The limit is checked when a player sends an invite, and checked again when the other player accepts. The site uses the players' current ranks from osu! (refreshed if older than 10 minutes) and their stored badge counts. The team page shows each player the best rank a teammate without badges may have.
- Badge counts are read from a player's own osu! profile: when they sign in to the site, and when the hosts run the **badge check** on the admin teams page, which reads every team member's profile one at a time (about a second each). osu!'s endpoint for many players at once, used for the daily rank refresh, doesn't include badges, and new badges are rare, so the badge check is run once at the end of registration, before the teams are frozen, to make sure every registered player's count is current.
- A player without a global rank can't register.
- Ranks are refreshed daily until registration closes; closing registration freezes them (and the badge counts). A team that goes over the limit because a player's rank improved or they got a badge after registering is flagged to the players and the hosts. It isn't removed automatically: the committee decides.

---

## Seeding

The bracket is seeded from the qualifier with the **Z-percentile** method described on the osu! wiki: [Common seeding methods](https://osu.ppy.sh/wiki/en/Tournaments/Common_seeding_methods).

In short:
1. On every qualifier map, a team's score (its two players' scores added up) is compared to every team that played that map. The comparison gives a Z-score.
2. The Z-score is turned into a percentile between 0 and 1.
3. A team's seeding points are the sum of its percentiles over the pool, and the highest total is seed 1.

If a team plays a map more than once, its last attempt counts. A map a team didn't play counts as −1.
