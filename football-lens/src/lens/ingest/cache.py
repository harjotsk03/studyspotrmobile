"""Cache untouched responses and append a fetch log."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = PROJECT_ROOT / "data" / "raw"
FETCH_LOG = RAW_DIR / "fetch_log.jsonl"


@dataclass(frozen=True)
class CachedResponse:
    source: str
    endpoint: str
    params: dict
    status_code: int
    content_type: str
    raw_path: Path
    fetched_at: str
    from_cache: bool
    body: bytes


def _cache_key(source: str, endpoint: str, params: dict) -> str:
    payload = json.dumps({"source": source, "endpoint": endpoint, "params": params}, sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def cache_path(source: str, endpoint: str, params: dict, suffix: str) -> Path:
    safe_endpoint = endpoint.strip("/").replace("/", "_") or "root"
    name = f"{safe_endpoint}_{_cache_key(source, endpoint, params)}{suffix}"
    return RAW_DIR / source / name


def read_cached(source: str, endpoint: str, params: dict) -> CachedResponse | None:
    meta_path = cache_path(source, endpoint, params, ".meta.json")
    if not meta_path.exists():
        return None
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    raw_path = Path(meta["raw_path"])
    if not raw_path.is_absolute():
        raw_path = PROJECT_ROOT / raw_path
    return CachedResponse(
        source=source,
        endpoint=endpoint,
        params=params,
        status_code=meta["status_code"],
        content_type=meta["content_type"],
        raw_path=raw_path,
        fetched_at=meta["fetched_at"],
        from_cache=True,
        body=raw_path.read_bytes(),
    )


def write_cache(
    *,
    source: str,
    endpoint: str,
    params: dict,
    status_code: int,
    content_type: str,
    body: bytes,
    suffix: str,
) -> CachedResponse:
    raw_path = cache_path(source, endpoint, params, suffix)
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    raw_path.write_bytes(body)
    fetched_at = datetime.now(UTC).isoformat()
    relative = raw_path.relative_to(PROJECT_ROOT).as_posix()
    meta = {
        "source": source,
        "endpoint": endpoint,
        "params": params,
        "status_code": status_code,
        "content_type": content_type,
        "fetched_at": fetched_at,
        "raw_path": relative,
    }
    cache_path(source, endpoint, params, ".meta.json").write_text(
        json.dumps(meta, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    with FETCH_LOG.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(meta, sort_keys=True) + "\n")
    return CachedResponse(
        source=source,
        endpoint=endpoint,
        params=params,
        status_code=status_code,
        content_type=content_type,
        raw_path=raw_path,
        fetched_at=fetched_at,
        from_cache=False,
        body=body,
    )
