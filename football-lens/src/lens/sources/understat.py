"""Understat adapter. Caches every response and refuses non-JSON bodies.

Understat is unofficial. Keep this module removable. Do not parse a holding page as data.
"""

from __future__ import annotations

import json
import time

import httpx

from lens.errors import SourceUnavailable
from lens.ingest.cache import CachedResponse, read_cached, write_cache

BASE = "https://understat.com"
MIN_INTERVAL_SECONDS = 2.0
USER_AGENT = "football-lens/0.1 (personal research; cached)"
_last_request_at = 0.0


def _wait_for_slot() -> None:
    global _last_request_at
    elapsed = time.monotonic() - _last_request_at
    if _last_request_at and elapsed < MIN_INTERVAL_SECONDS:
        time.sleep(MIN_INTERVAL_SECONDS - elapsed)
    _last_request_at = time.monotonic()


def fetch(endpoint: str, params: dict | None = None, *, client: httpx.Client | None = None) -> CachedResponse:
    params = params or {}
    cached = read_cached("understat", endpoint, params)
    if cached is not None:
        return cached

    _wait_for_slot()
    url = f"{BASE}/{endpoint.lstrip('/')}"
    owns_client = client is None
    client = client or httpx.Client(
        timeout=30.0,
        headers={"User-Agent": USER_AGENT, "X-Requested-With": "XMLHttpRequest"},
    )
    try:
        response = client.get(url, params=params)
    finally:
        if owns_client:
            client.close()

    content_type = response.headers.get("content-type", "")
    suffix = ".json" if "json" in content_type else ".html"
    return write_cache(
        source="understat",
        endpoint=endpoint,
        params=params,
        status_code=response.status_code,
        content_type=content_type,
        body=response.content,
        suffix=suffix,
    )


def require_json(cached: CachedResponse) -> dict | list:
    try:
        payload = json.loads(cached.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SourceUnavailable(
            "Understat did not return JSON. The cached body was left untouched and no fields were inferred."
        ) from exc
    if not isinstance(payload, (dict, list)):
        raise SourceUnavailable("Understat JSON was neither an object nor a list.")
    return payload
