"""API-Football adapter. The key stays in the environment and is never written to the cache."""

from __future__ import annotations

import os

import httpx

from lens.errors import MissingCredential
from lens.ingest.cache import CachedResponse, read_cached, write_cache

BASE = "https://v3.football.api-sports.io"


def api_key() -> str:
    key = os.environ.get("API_FOOTBALL_KEY", "").strip()
    if not key:
        raise MissingCredential("API_FOOTBALL_KEY is not set. Add it to football-lens/.env.")
    return key


def fetch(endpoint: str, params: dict | None = None, *, client: httpx.Client | None = None) -> CachedResponse:
    params = params or {}
    cached = read_cached("api_football", endpoint, params)
    if cached is not None:
        return cached

    key = api_key()
    url = f"{BASE}/{endpoint.lstrip('/')}"
    owns_client = client is None
    # Docs allow GET and the x-apisports-key header.
    client = client or httpx.Client(timeout=30.0, headers={"x-apisports-key": key})
    try:
        response = client.get(url, params=params)
    finally:
        if owns_client:
            client.close()

    return write_cache(
        source="api_football",
        endpoint=endpoint,
        params=params,
        status_code=response.status_code,
        content_type=response.headers.get("content-type", ""),
        body=response.content,
        suffix=".json",
    )


def fetch_without_key_for_probe(endpoint: str = "status") -> CachedResponse:
    """Record the unauthenticated error body. This is not a match-data fetch."""
    params: dict = {}
    cached = read_cached("api_football", endpoint, {"probe": "missing_key", **params})
    if cached is not None:
        return cached
    response = httpx.get(f"{BASE}/{endpoint.lstrip('/')}", timeout=30.0)
    return write_cache(
        source="api_football",
        endpoint=endpoint,
        params={"probe": "missing_key"},
        status_code=response.status_code,
        content_type=response.headers.get("content-type", ""),
        body=response.content,
        suffix=".json",
    )
