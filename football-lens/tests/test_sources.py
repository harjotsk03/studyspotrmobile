import json
from pathlib import Path

import httpx
import pytest

from lens.errors import MissingCredential, SourceUnavailable
from lens.ingest import cache
from lens.sources import api_football, statsbomb, understat


@pytest.fixture
def raw_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    raw = tmp_path / "data" / "raw"
    raw.mkdir(parents=True)
    monkeypatch.setattr(cache, "PROJECT_ROOT", tmp_path)
    monkeypatch.setattr(cache, "RAW_DIR", raw)
    monkeypatch.setattr(cache, "FETCH_LOG", raw / "fetch_log.jsonl")
    return raw


def test_statsbomb_second_fetch_uses_cache(raw_dir: Path) -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(200, json=[{"competition_id": 2}], headers={"content-type": "application/json"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    first = statsbomb.fetch_json("competitions.json", client=client)
    second = statsbomb.fetch_json("competitions.json", client=client)

    assert calls["count"] == 1
    assert first.from_cache is False
    assert second.from_cache is True
    assert second.body == first.body
    assert (raw_dir / "fetch_log.jsonl").read_text(encoding="utf-8").count("\n") == 1


def test_understat_holding_page_is_cached_and_rejected(raw_dir: Path) -> None:
    html = b"<html><body>We will come back soon</body></html>"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=html, headers={"content-type": "text/html"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    cached = understat.fetch("getLeagueData/EPL/2026", client=client)

    assert cached.raw_path.exists()
    assert cached.body == html
    with pytest.raises(SourceUnavailable):
        understat.require_json(cached)


def test_understat_rate_limit_waits(monkeypatch: pytest.MonkeyPatch, raw_dir: Path) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(understat, "_last_request_at", 0.0)
    monkeypatch.setattr(understat.time, "monotonic", lambda: 10.0)
    monkeypatch.setattr(understat.time, "sleep", lambda seconds: sleeps.append(seconds))

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"dates": []}, headers={"content-type": "application/json"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    understat.fetch("getLeagueData/EPL/2025", client=client)
    understat.fetch("getLeagueData/EPL/2024", client=client)

    assert sleeps == [understat.MIN_INTERVAL_SECONDS]


def test_api_football_requires_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("API_FOOTBALL_KEY", raising=False)
    with pytest.raises(MissingCredential):
        api_football.api_key()


def test_api_football_cache_does_not_store_key(raw_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_FOOTBALL_KEY", "secret-test-key")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-apisports-key"] == "secret-test-key"
        return httpx.Response(
            200,
            json={"get": "status", "errors": [], "response": {}},
            headers={"content-type": "application/json"},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler), headers={"x-apisports-key": "secret-test-key"})
    cached = api_football.fetch("status", client=client)
    stored = cached.raw_path.read_bytes() + (raw_dir / "fetch_log.jsonl").read_bytes()
    assert b"secret-test-key" not in stored
    assert json.loads(cached.body)["get"] == "status"
