"""Fetch one raw response from each source and print a field summary. No parsers."""

from __future__ import annotations

import json
from collections import Counter

from lens.errors import MissingCredential, SourceUnavailable
from lens.sources import api_football, statsbomb, understat


def _keys(value: object) -> list[str]:
    if isinstance(value, dict):
        return sorted(value)
    return []


def probe() -> dict:
    summary: dict = {"sources": {}}

    understat_response = understat.fetch("getLeagueData/EPL/2026")
    understat_entry = {
        "status_code": understat_response.status_code,
        "content_type": understat_response.content_type,
        "raw_path": str(understat_response.raw_path),
        "bytes": len(understat_response.body),
        "usable_json": False,
    }
    try:
        payload = understat.require_json(understat_response)
        understat_entry["usable_json"] = True
        understat_entry["top_level_keys"] = _keys(payload)
    except SourceUnavailable as exc:
        understat_entry["unavailable"] = str(exc)
        text = understat_response.body.decode("utf-8", errors="replace")
        understat_entry["holding_page"] = "We will come back soon" in text
    summary["sources"]["understat"] = understat_entry

    try:
        status = api_football.fetch("status")
        summary["sources"]["api_football"] = {
            "status_code": status.status_code,
            "raw_path": str(status.raw_path),
            "authenticated": True,
        }
    except MissingCredential as exc:
        probe_response = api_football.fetch_without_key_for_probe("status")
        body = json.loads(probe_response.body.decode("utf-8"))
        summary["sources"]["api_football"] = {
            "status_code": probe_response.status_code,
            "raw_path": str(probe_response.raw_path),
            "authenticated": False,
            "missing_credential": str(exc),
            "top_level_keys": _keys(body),
            "error_keys": _keys(body.get("errors")),
            "errors": body.get("errors"),
        }

    competitions = json.loads(statsbomb.fetch_json("competitions.json").body)
    summary["sources"]["statsbomb"] = {
        "competitions_rows": len(competitions),
        "competition_keys": _keys(competitions[0]),
        "premier_league_seasons": [
            {
                "season_id": row["season_id"],
                "season_name": row["season_name"],
                "match_available": row.get("match_available"),
            }
            for row in competitions
            if row.get("competition_id") == 2
        ],
    }

    matches = json.loads(statsbomb.fetch_json("matches/2/27.json").body)
    summary["sources"]["statsbomb"]["matches_2_27"] = {
        "rows": len(matches),
        "match_keys": _keys(matches[0]),
        "home_team_keys": _keys(matches[0]["home_team"]),
    }

    # Field sample only: Manchester United v Aston Villa, 2016-04-16, StatsBomb match 3754295.
    # This is not the Phase 0 fixture. The most recent meeting has not been identified.
    events = json.loads(statsbomb.fetch_json("events/3754295.json").body)
    shots = [event for event in events if event.get("type", {}).get("name") == "Shot"]
    summary["sources"]["statsbomb"]["events_3754295"] = {
        "rows": len(events),
        "event_keys_first_row": _keys(events[0]),
        "type_counts": dict(Counter(event.get("type", {}).get("name") for event in events)),
        "shot_rows": len(shots),
        "shot_keys": _keys(shots[0]) if shots else [],
        "shot_detail_keys": _keys(shots[0].get("shot")) if shots else [],
    }
    lineups = json.loads(statsbomb.fetch_json("lineups/3754295.json").body)
    summary["sources"]["statsbomb"]["lineups_3754295"] = {
        "teams": len(lineups),
        "team_keys": _keys(lineups[0]),
        "player_keys": _keys(lineups[0]["lineup"][0]),
    }
    return summary


def main() -> None:
    print(json.dumps(probe(), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
