# Data notes

Fetched on 31 Dec 2026 around 05:21 UTC. Raw bodies are cached under `data/raw/` and are not committed.

## Understat

Terms: no public terms page was found. `https://understat.com/robots.txt`, the home page, and `GET /getLeagueData/EPL/2026` each returned HTTP 200, `Content-Type: text/html`, and the same 26,719-byte page. The visible text included `We will come back soon`. `Last-Modified` was `Tue, 03 Nov 2026 20:54:28 GMT`.

No JSON keys were available. Shot coordinates, xG, and the current Manchester United v Aston Villa match are unavailable from Understat until it returns JSON again.

## API-Football

Terms: [API-Football terms](https://www.api-football.com/terms), last updated 21 May 2025. The API may be used to build applications. Reselling the data is not allowed. The user is responsible for any further licence needed to publish competition data.

`GET https://v3.football.api-sports.io/status` without a key returned HTTP 403 and JSON with these top-level keys:

- `get`
- `parameters`
- `errors`
- `results`
- `paging`
- `response`

`errors` contained `token` and `error`. The `token` message was `Missing application key, Check our documentation on how to add your API key in headers.` `results` was `0` and `response` was an empty list.

No fixture, event, lineup, or statistic fields were returned. Those metrics stay unavailable until a key is configured and a real match response is saved.

Documentation says requests use `GET` and the `x-apisports-key` header. `/status` is documented as not counting against the daily quota. Match endpoints were not called.

## StatsBomb Open Data

Terms: the [open-data README](https://github.com/statsbomb/open-data) asks that published analysis name StatsBomb as the source and use the StatsBomb logo. The Public Data User Agreement limits use to research and genuine interest, forbids redistributing or selling the data, and requires the StatsBomb logo on published analysis.

`competitions.json` returned 80 rows. Keys on the first row:

- `competition_gender`
- `competition_id`
- `competition_international`
- `competition_name`
- `competition_youth`
- `country_name`
- `match_available`
- `match_available_360`
- `match_updated`
- `match_updated_360`
- `season_id`
- `season_name`

Premier League rows present:

- `season_id` 27, `2015/2016`, `match_available` `2025-12-17T14:38:00.447595`
- `season_id` 44, `2003/2004`, `match_available` `2025-06-24T13:53:07.585114`

`matches/2/27.json` returned 380 matches. Keys on the first row:

- `away_score`, `away_team`, `competition`, `competition_stage`
- `home_score`, `home_team`, `kick_off`, `last_updated`, `last_updated_360`
- `match_date`, `match_id`, `match_status`, `match_status_360`, `match_week`
- `metadata`, `referee`, `season`, `stadium`

`home_team` keys: `country`, `home_team_gender`, `home_team_group`, `home_team_id`, `home_team_name`, `managers`.

Manchester United v Aston Villa rows in that file:

- match `3754107`, `2015-08-14`, Aston Villa 0-1 Manchester United, kick off `20:45:00.000`
- match `3754295`, `2016-04-16`, Manchester United 1-0 Aston Villa, kick off `16:00:00.000`

The timezone of `kick_off` is not a field in this file. StatsBomb team IDs in those rows: Manchester United `39`, Aston Villa `59`.

`events/3754295.json` returned 3,454 events. Keys on the first row:

- `duration`, `id`, `index`, `minute`, `period`, `play_pattern`
- `possession`, `possession_team`, `second`, `tactics`, `team`, `timestamp`, `type`

Shot events: 21. A shot row also had `location`, `player`, `position`, `related_events`, and `shot`. The `shot` object keys were `body_part`, `end_location`, `first_time`, `freeze_frame`, `key_pass_id`, `outcome`, `statsbomb_xg`, `technique`, and `type`. One shot location in that file was `[89.1, 38.6]`. One shot outcome name was `Off T`. One shot had outcome name `Goal`. No `Own Goal For` or `Own Goal Against` events were present. Periods present: 1 and 2.

`lineups/3754295.json` returned 2 teams. Team keys: `lineup`, `team_id`, `team_name`. Player keys: `cards`, `country`, `jersey_number`, `player_id`, `player_name`, `player_nickname`, `positions`. A position entry had `position_id`, `position`, `from`, `to`, `from_period`, `to_period`, `start_reason`, and `end_reason`.

This StatsBomb match is a historical field sample. It is not the most recent Manchester United v Aston Villa league meeting.

## Unavailable for Phase 0

- Current-season shot map: Understat is not returning JSON, and API-Football does not provide pitch coordinates.
- Most recent United v Villa score and kickoff: no current fixture response has been saved.
- Touch heat maps and off-ball positions: not available from these sources.
