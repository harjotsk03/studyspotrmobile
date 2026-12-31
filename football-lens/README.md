# Football Lens

Opponent reports and entertainment scores for football matches. This folder is the project root.

## Current stop

The repo is set up. One raw response from each planned source has been fetched and the fields that actually came back are listed in [DATA_NOTES.md](DATA_NOTES.md). Parsers, plots, and Phase 0 ingestion wait for approval.

## Setup

```bash
cd football-lens
cp .env.example .env
uv sync
uv run python -m lens.ingest.probe
uv run pytest
```

Put `API_FOOTBALL_KEY` in `.env`. Raw responses stay in `data/raw/` and are not committed.

## Sources

- API-Football for fixtures, events, and team stats. A key is required. This source does not provide pitch coordinates.
- Understat for Premier League shot locations and xG, behind a removable adapter. Cache every response and wait about 2 seconds between requests.
- StatsBomb Open Data for historical events with locations. Credit StatsBomb and use their logo if analysis from this data is published. Do not redistribute the raw files.

Current-season touch heat maps are not available from these sources.

## Attribution

StatsBomb Open Data is used under the StatsBomb Public Data User Agreement. If you publish analysis based on it, state that the source is StatsBomb and use the logo from the [StatsBomb media pack](https://statsbomb.com/media-pack/).
