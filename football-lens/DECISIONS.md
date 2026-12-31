# Decisions

## Project location

The user asked for a new folder. The project lives in `football-lens/` inside this repository so it stays separate from the mobile app.

## Stop before parsers

The build spec says to set up the repo, fetch one real response from each source, summarise the fields, and stop before writing parsers. That is the current boundary.

## No invented fixtures or IDs

The most recent Manchester United v Aston Villa league match is not recorded here. Understat returned a holding page, and API-Football was called without a key, so no current fixture list was available. StatsBomb IDs in `config/teams.yaml` were copied from the saved 2015/16 matches file and are source IDs, not canonical IDs.

## Understat stays behind an adapter

Understat has no official API. Responses are cached, requests are spaced by 2 seconds, and a non-JSON body is stored and then rejected. The adapter can be removed without changing the rest of the layout.

## API-Football key

The key is read from `API_FOOTBALL_KEY` and sent only as `x-apisports-key`. It is not written to the cache or the fetch log. Without a key, the probe records the unauthenticated error response and does not invent match fields.

## Raw data is not committed

Third-party responses stay in `data/raw/`, which is gitignored. Field notes describe keys and counts only.

## StatsBomb sample match

Match `3754295` (Manchester United v Aston Villa, 2016-04-16) was fetched only to list event, shot, and lineup fields. It is not the Phase 0 match.
