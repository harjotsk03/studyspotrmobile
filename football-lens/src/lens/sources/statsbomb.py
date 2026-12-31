"""StatsBomb Open Data adapter. Raw GitHub JSON only; no parser."""

from __future__ import annotations

import httpx

from lens.ingest.cache import CachedResponse, read_cached, write_cache

BASE = "https://raw.githubusercontent.com/statsbomb/open-data/master/data"
USER_AGENT = "football-lens/0.1 (personal research; cached)"


def fetch_json(endpoint: str, params: dict | None = None, *, client: httpx.Client | None = None) -> CachedResponse:
    params = params or {}
    cached = read_cached("statsbomb", endpoint, params)
    if cached is not None:
        return cached

    url = f"{BASE}/{endpoint.lstrip('/')}"
    owns_client = client is None
    client = client or httpx.Client(timeout=60.0, headers={"User-Agent": USER_AGENT})
    try:
        response = client.get(url)
        response.raise_for_status()
    finally:
        if owns_client:
            client.close()

    return write_cache(
        source="statsbomb",
        endpoint=endpoint,
        params=params,
        status_code=response.status_code,
        content_type=response.headers.get("content-type", ""),
        body=response.content,
        suffix=".json",
    )
